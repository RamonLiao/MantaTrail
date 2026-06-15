/// Red-team round (sui-red-team gate, Phase 3). Covers attack surface NOT already
/// hit by signal_market_tests.move:
///   R1 Integer abuse  — MAX_U64 price: u128 fee math must not overflow / mis-split.
///   R2 Integer/DoS    — period_ms = MAX_U64: expiry add must ABORT (not wrap).
///   R3 Economic       — fee rounds to 0 on tiny price (documents by-design skip).
///   R4 Economic       — double subscribe mints two independent subs (no nonce reuse).
///   R5 Access/accting — withdraw_all (TreasuryCap-gated) drains exactly; reusable.
/// Each reuses the proven helpers from signal_market_tests via re-declared locals
/// (tests modules can't import each other's helpers).
#[test_only]
module quantlab::red_team_signal_market;

use quantlab::signal_market::{Self, Treasury, SignalListing, Subscription, TreasuryCap};
use quantlab::artifact;
use quantlab::workspace::{Self, Workspace, OwnerCap, MemberCap};
use std::string;
use sui::clock;
use sui::coin::{Self, Coin};
use sui::sui::SUI;
use sui::test_scenario as ts;

const OWNER: address = @0xA;
const ALICE: address = @0xB;   // member / seller
const BOB: address = @0xC;     // subscriber
const PERIOD: u64 = 100_000;
const SUB_TS: u64 = 1_000_000;
const MAX_U64: u64 = 18_446_744_073_709_551_615;

fun fill(n: u64, b: u8): vector<u8> {
    let mut v = vector[];
    let mut i = 0;
    while (i < n) { v.push_back(b); i = i + 1; };
    v
}

fun new_workspace(scn: &mut ts::Scenario, owner: address, name: vector<u8>, member: address): ID {
    scn.next_tx(owner);
    let clk = clock::create_for_testing(scn.ctx());
    workspace::create(string::utf8(name), &clk, scn.ctx());
    clk.destroy_for_testing();
    let eff = scn.next_tx(owner);
    let ws_id = eff.shared()[0];
    let cap = scn.take_from_sender<OwnerCap>();
    let mut ws = ts::take_shared_by_id<Workspace>(scn, ws_id);
    workspace::grant_member(&cap, &mut ws, member, scn.ctx());
    ts::return_shared(ws);
    scn.return_to_sender(cap);
    ws_id
}

fun mint_at(scn: &mut ts::Scenario, ts_ms: u64): ID {
    let mcap = scn.take_from_sender<MemberCap>();
    let mut clk = clock::create_for_testing(scn.ctx());
    clk.set_for_testing(ts_ms);
    let a = artifact::mint(
        &mcap, fill(32, 0xBB), fill(32, 0xAA), artifact::kind_strategy(),
        string::utf8(b"{}"), true, fill(8, 0x01), &clk, scn.ctx(),
    );
    let id = object::id(&a);
    transfer::public_freeze_object(a);
    clk.destroy_for_testing();
    scn.return_to_sender(mcap);
    id
}

fun list_priced(scn: &mut ts::Scenario, member: address, art: ID, price: u64, period: u64): ID {
    scn.next_tx(member);
    {
        let mcap = scn.take_from_sender<MemberCap>();
        let a = ts::take_immutable_by_id<artifact::Artifact>(scn, art);
        signal_market::list(&mcap, &a, price, period, vector[1, 2, 3], scn.ctx());
        ts::return_immutable(a);
        scn.return_to_sender(mcap);
    };
    let eff = scn.next_tx(member);
    eff.shared()[0]
}

fun subscribe_as(scn: &mut ts::Scenario, buyer: address, listing_id: ID, pay_amount: u64, clk_ms: u64) {
    scn.next_tx(buyer);
    let listing = ts::take_shared_by_id<SignalListing>(scn, listing_id);
    let mut treasury = ts::take_shared<Treasury>(scn);
    let mut clk = clock::create_for_testing(scn.ctx());
    clk.set_for_testing(clk_ms);
    let pay = coin::mint_for_testing<SUI>(pay_amount, scn.ctx());
    signal_market::subscribe(&listing, &mut treasury, pay, &clk, scn.ctx());
    clk.destroy_for_testing();
    ts::return_shared(listing);
    ts::return_shared(treasury);
}

fun setup(scn: &mut ts::Scenario, price: u64, period: u64): ID {
    new_workspace(scn, OWNER, b"alpha-lab", ALICE);
    scn.next_tx(OWNER);
    signal_market::init_for_testing(scn.ctx());
    scn.next_tx(ALICE);
    let art = mint_at(scn, 1_000);
    list_priced(scn, ALICE, art, price, period)
}

// === R1: MAX_U64 price — fee math at the absolute u64 ceiling must not overflow ===
#[test]
fun rt_max_price_fee_math_no_overflow() {
    let mut scn = ts::begin(OWNER);
    let listing_id = setup(&mut scn, MAX_U64, PERIOD);
    subscribe_as(&mut scn, BOB, listing_id, MAX_U64, SUB_TS); // pay exactly

    // fee = floor(MAX_U64 * 500 / 10000); seller = MAX_U64 - fee. Sum == price (no leak/mint).
    let fee: u64 = ((MAX_U64 as u128) * 500 / 10_000) as u64;
    scn.next_tx(ALICE);
    {
        let treasury = ts::take_shared<Treasury>(&scn);
        assert!(signal_market::treasury_value(&treasury) == fee, 0);
        ts::return_shared(treasury);
        let c = scn.take_from_sender<Coin<SUI>>();
        assert!(coin::value(&c) == MAX_U64 - fee, 1);
        scn.return_to_sender(c);
    };
    scn.end();
}

// === R2: period_ms = MAX_U64 — expiry add overflows → MUST abort, never wrap ===
#[test]
#[expected_failure(arithmetic_error, location = quantlab::signal_market)]
fun rt_period_overflow_aborts() {
    let mut scn = ts::begin(OWNER);
    let listing_id = setup(&mut scn, 1_000, MAX_U64);
    // expiry = SUB_TS + MAX_U64 → overflow abort inside subscribe (self-DoS, but safe).
    subscribe_as(&mut scn, BOB, listing_id, 1_000, SUB_TS);
    abort
}

// === R3: tiny price — fee rounds to 0 (by-design). Documents the rounding floor. ===
#[test]
fun rt_tiny_price_fee_rounds_to_zero() {
    // 19 * 500 / 10000 = 9500/10000 = 0. Platform takes nothing; seller gets all 19.
    let mut scn = ts::begin(OWNER);
    let listing_id = setup(&mut scn, 19, PERIOD);
    subscribe_as(&mut scn, BOB, listing_id, 19, SUB_TS);

    scn.next_tx(ALICE);
    {
        let treasury = ts::take_shared<Treasury>(&scn);
        assert!(signal_market::treasury_value(&treasury) == 0, 0); // rounded-down fee
        ts::return_shared(treasury);
        let c = scn.take_from_sender<Coin<SUI>>();
        assert!(coin::value(&c) == 19, 1); // seller keeps full price
        scn.return_to_sender(c);
    };
    scn.end();
}

// === R4: double subscribe — two independent Subscriptions, no replay/nonce reuse ===
#[test]
fun rt_double_subscribe_two_independent_subs() {
    let mut scn = ts::begin(OWNER);
    let listing_id = setup(&mut scn, 1_000, PERIOD);
    subscribe_as(&mut scn, BOB, listing_id, 1_000, SUB_TS);
    subscribe_as(&mut scn, BOB, listing_id, 1_000, SUB_TS + 10);

    scn.next_tx(BOB);
    {
        let s1 = scn.take_from_sender<Subscription>();
        let s2 = scn.take_from_sender<Subscription>();
        // distinct objects, both bound to this listing & buyer.
        assert!(object::id(&s1) != object::id(&s2), 0);
        assert!(signal_market::sub_subscriber(&s1) == BOB, 1);
        assert!(signal_market::sub_subscriber(&s2) == BOB, 2);
        scn.return_to_sender(s1);
        scn.return_to_sender(s2);
    };
    // Treasury accrued both fees (2 × 50).
    scn.next_tx(BOB);
    {
        let treasury = ts::take_shared<Treasury>(&scn);
        assert!(signal_market::treasury_value(&treasury) == 100, 3);
        ts::return_shared(treasury);
    };
    scn.end();
}

// === R5: withdraw_all is TreasuryCap-gated, drains exactly, treasury stays reusable ===
#[test]
fun rt_withdraw_all_drains_exact_and_reusable() {
    let mut scn = ts::begin(OWNER);
    let listing_id = setup(&mut scn, 1_000, PERIOD);
    subscribe_as(&mut scn, BOB, listing_id, 1_000, SUB_TS); // treasury = 50

    // OWNER holds the TreasuryCap (init handed it to publisher).
    scn.next_tx(OWNER);
    {
        let cap = scn.take_from_sender<TreasuryCap>();
        let mut treasury = ts::take_shared<Treasury>(&scn);
        let drained = signal_market::withdraw_all(&cap, &mut treasury, scn.ctx());
        assert!(coin::value(&drained) == 50, 0);
        assert!(signal_market::treasury_value(&treasury) == 0, 1); // emptied
        coin::burn_for_testing(drained);
        ts::return_shared(treasury);
        scn.return_to_sender(cap);
    };

    // Treasury still works after drain — next subscribe re-accrues.
    subscribe_as(&mut scn, BOB, listing_id, 1_000, SUB_TS + 5);
    scn.next_tx(BOB);
    {
        let treasury = ts::take_shared<Treasury>(&scn);
        assert!(signal_market::treasury_value(&treasury) == 50, 2);
        ts::return_shared(treasury);
    };
    scn.end();
}
