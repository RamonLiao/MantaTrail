#[test_only]
module quantlab::signal_market_tests;

use quantlab::signal_market::{Self, Treasury, SignalListing, Subscription};
use quantlab::artifact::{Self, Artifact};
use quantlab::workspace::{Self, Workspace, OwnerCap, MemberCap};
use std::string;
use sui::clock;
use sui::coin::{Self, Coin};
use sui::sui::SUI;
use sui::test_scenario as ts;

const OWNER: address = @0xA;   // workspace owner + treasury publisher
const ALICE: address = @0xB;   // member / seller
const BOB: address = @0xC;     // subscriber / buyer
const OWNER2: address = @0xD;  // owner of a second workspace (cross-workspace test)
const CAROL: address = @0xE;   // member of the second workspace

const PRICE: u64 = 1_000;
const PERIOD: u64 = 100_000;
const SUB_TS: u64 = 1_000_000;        // clock at subscribe time
const EXPIRY: u64 = 1_100_000;        // SUB_TS + PERIOD

// === helpers ===

fun fill(n: u64, b: u8): vector<u8> {
    let mut v = vector[];
    let mut i = 0;
    while (i < n) { v.push_back(b); i = i + 1; };
    v
}

/// Create a workspace owned by `owner`, grant `member` a MemberCap, return its ID.
/// (Same pattern as lineage_tests: distinct owner per workspace keeps
/// `take_from_sender<OwnerCap>` unambiguous; resolve the Workspace by tx effects.)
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

/// Publish-time setup: share the single `Treasury`, hand `TreasuryCap` to `publisher`.
fun setup_treasury(scn: &mut ts::Scenario, publisher: address) {
    scn.next_tx(publisher);
    signal_market::init_for_testing(scn.ctx());
}

/// Mint an artifact stamped at `ts_ms` with the given `encrypted` flag, freeze it,
/// return its ID. Caller must already be in a tx sent by the minting member.
fun mint_at(scn: &mut ts::Scenario, ts_ms: u64, encrypted: bool): ID {
    let mcap = scn.take_from_sender<MemberCap>();
    let mut clk = clock::create_for_testing(scn.ctx());
    clk.set_for_testing(ts_ms);
    let a = artifact::mint(
        &mcap,
        fill(32, 0xBB),
        fill(32, 0xAA),
        artifact::kind_strategy(),
        string::utf8(b"{}"),
        encrypted,
        if (encrypted) fill(8, 0x01) else vector[],
        &clk,
        scn.ctx(),
    );
    let id = object::id(&a);
    transfer::public_freeze_object(a);
    clk.destroy_for_testing();
    scn.return_to_sender(mcap);
    id
}

/// As `member`, list the (frozen, encrypted) artifact and return the shared listing ID.
fun list_encrypted(
    scn: &mut ts::Scenario,
    member: address,
    artifact_id: ID,
    prefix: vector<u8>,
): ID {
    list_encrypted_priced(scn, member, artifact_id, prefix, PRICE)
}

/// Same as `list_encrypted` but with an explicit price (monkey-test variant).
fun list_encrypted_priced(
    scn: &mut ts::Scenario,
    member: address,
    artifact_id: ID,
    prefix: vector<u8>,
    price: u64,
): ID {
    scn.next_tx(member);
    {
        let mcap = scn.take_from_sender<MemberCap>();
        let art = ts::take_immutable_by_id<Artifact>(scn, artifact_id);
        signal_market::list(&mcap, &art, price, PERIOD, prefix, scn.ctx());
        ts::return_immutable(art);
        scn.return_to_sender(mcap);
    };
    let eff = scn.next_tx(member);
    eff.shared()[0]
}

/// As `buyer`, subscribe to `listing_id` paying `pay_amount` at clock `clk_ms`.
/// Leaves the Subscription owned by `buyer`; returns shared objects cleanly.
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

/// Full happy-path fixture: workspace + treasury + one encrypted listing.
/// Returns (workspace_id, listing_id, artifact_id).
fun setup_listing(scn: &mut ts::Scenario, prefix: vector<u8>): (ID, ID, ID) {
    let ws_id = new_workspace(scn, OWNER, b"alpha-lab", ALICE);
    setup_treasury(scn, OWNER);
    scn.next_tx(ALICE);
    let art = mint_at(scn, 1_000, true);
    let listing_id = list_encrypted(scn, ALICE, art, prefix);
    (ws_id, listing_id, art)
}

// === happy: list derives fields from cap + artifact, not caller ===

#[test]
fun list_creates_listing_with_derived_fields() {
    let mut scn = ts::begin(OWNER);
    let (ws_id, listing_id, art) = setup_listing(&mut scn, vector[1, 2, 3]);

    scn.next_tx(ALICE);
    {
        let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_id);
        assert!(signal_market::listing_workspace_id(&listing) == ws_id, 0);
        assert!(signal_market::listing_artifact_id(&listing) == art, 1);
        assert!(signal_market::listing_seller(&listing) == ALICE, 2);
        assert!(signal_market::listing_price(&listing) == PRICE, 3);
        assert!(signal_market::listing_period_ms(&listing) == PERIOD, 4);
        assert!(signal_market::listing_platform_bps(&listing) == signal_market::platform_bps(), 5);
        assert!(signal_market::listing_seal_prefix(&listing) == vector[1, 2, 3], 6);
        ts::return_shared(listing);
    };
    scn.end();
}

// === happy: subscribe splits fee, pays seller, refunds change, mints sub ===

#[test]
fun subscribe_splits_fee_refunds_and_mints_sub() {
    let mut scn = ts::begin(OWNER);
    let (_ws, listing_id, _art) = setup_listing(&mut scn, vector[1, 2, 3]);

    // BOB pays 1500 for a 1000 listing → fee 50, seller 950, refund 500.
    scn.next_tx(BOB);
    {
        let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_id);
        let mut treasury = ts::take_shared<Treasury>(&scn);
        let mut clk = clock::create_for_testing(scn.ctx());
        clk.set_for_testing(SUB_TS);
        let pay = coin::mint_for_testing<SUI>(1_500, scn.ctx());
        signal_market::subscribe(&listing, &mut treasury, pay, &clk, scn.ctx());
        assert!(signal_market::treasury_value(&treasury) == 50, 0); // 5% of 1000
        clk.destroy_for_testing();
        ts::return_shared(listing);
        ts::return_shared(treasury);
    };

    // Seller ALICE received 950.
    scn.next_tx(ALICE);
    {
        let c = scn.take_from_sender<Coin<SUI>>();
        assert!(coin::value(&c) == 950, 1);
        scn.return_to_sender(c);
    };

    // Buyer BOB received a 500 refund and a Subscription with derived fields.
    scn.next_tx(BOB);
    {
        let c = scn.take_from_sender<Coin<SUI>>();
        assert!(coin::value(&c) == 500, 2);
        scn.return_to_sender(c);
        let sub = scn.take_from_sender<Subscription>();
        assert!(signal_market::sub_listing_id(&sub) == listing_id, 3);
        assert!(signal_market::sub_subscriber(&sub) == BOB, 4);
        assert!(signal_market::sub_expiry_ms(&sub) == EXPIRY, 5);
        scn.return_to_sender(sub);
    };
    scn.end();
}

// === edge: exact payment leaves no dust coin (destroy_zero branch) ===

#[test]
fun subscribe_exact_payment_no_change() {
    let mut scn = ts::begin(OWNER);
    let (_ws, listing_id, _art) = setup_listing(&mut scn, vector[1, 2, 3]);

    subscribe_as(&mut scn, BOB, listing_id, PRICE, SUB_TS); // pay exactly 1000

    scn.next_tx(BOB);
    {
        // No refund coin should exist for the buyer — zero change was destroyed.
        assert!(!ts::has_most_recent_for_sender<Coin<SUI>>(&scn), 0);
        let sub = scn.take_from_sender<Subscription>();
        scn.return_to_sender(sub);
    };
    scn.end();
}

// === happy: seal_approve releases the key for a valid subscriber ===

#[test]
fun seal_approve_allows_valid_subscriber() {
    let mut scn = ts::begin(OWNER);
    let (_ws, listing_id, _art) = setup_listing(&mut scn, vector[1, 2, 3]);
    subscribe_as(&mut scn, BOB, listing_id, PRICE, SUB_TS);

    scn.next_tx(BOB);
    {
        let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_id);
        let sub = scn.take_from_sender<Subscription>();
        let mut clk = clock::create_for_testing(scn.ctx());
        clk.set_for_testing(SUB_TS + 50_000); // still within the period
        // id begins with the listing's prefix [1,2,3]
        signal_market::seal_approve(vector[1, 2, 3, 9, 9], &sub, &listing, &clk, scn.ctx());
        clk.destroy_for_testing();
        scn.return_to_sender(sub);
        ts::return_shared(listing);
    };
    scn.end();
}

// === R4 regression: a non-owner cannot approve with someone else's Subscription ===
// Subscription object ids are public on-chain. Without the sender binding, anyone who
// learns BOB's sub id could reference it in their own Seal dry-run and decrypt.
// Live testnet check 2026-06-13: NOT exploitable for the OWNED Subscription (key servers
// reject a non-owned object input before the policy runs); this locks in the binding as
// defense-in-depth and guards against Subscription ever becoming shared.
#[test]
#[expected_failure(abort_code = signal_market::E_NO_ACCESS)]
fun seal_approve_rejects_non_owner() {
    let mut scn = ts::begin(OWNER);
    let (_ws, listing_id, _art) = setup_listing(&mut scn, vector[1, 2, 3]);
    subscribe_as(&mut scn, BOB, listing_id, PRICE, SUB_TS); // sub owned by BOB

    scn.next_tx(ALICE); // attacker, not the subscriber
    let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_id);
    let sub = ts::take_from_address<Subscription>(&scn, BOB); // references BOB's sub
    let mut clk = clock::create_for_testing(scn.ctx());
    clk.set_for_testing(SUB_TS + 50_000); // unexpired: only the sender check should fail
    signal_market::seal_approve(vector[1, 2, 3], &sub, &listing, &clk, scn.ctx()); // E_NO_ACCESS
    abort
}

// === failure: subscription for a different listing cannot approve ===

#[test]
#[expected_failure(abort_code = signal_market::E_NO_ACCESS)]
fun seal_approve_rejects_wrong_listing() {
    let mut scn = ts::begin(OWNER);
    let (_ws, listing_a, _art_a) = setup_listing(&mut scn, vector[1, 2, 3]);

    // A second listing B in the same workspace.
    scn.next_tx(ALICE);
    let art_b = mint_at(&mut scn, 1_100, true);
    let listing_b = list_encrypted(&mut scn, ALICE, art_b, vector[1, 2, 3]);

    subscribe_as(&mut scn, BOB, listing_a, PRICE, SUB_TS); // sub is for A

    scn.next_tx(BOB);
    let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_b); // wrong listing
    let sub = scn.take_from_sender<Subscription>();
    let mut clk = clock::create_for_testing(scn.ctx());
    clk.set_for_testing(SUB_TS + 50_000);
    signal_market::seal_approve(vector[1, 2, 3], &sub, &listing, &clk, scn.ctx()); // E_NO_ACCESS
    abort
}

// === failure: id outside the listing's prefix namespace ===

#[test]
#[expected_failure(abort_code = signal_market::E_NO_ACCESS)]
fun seal_approve_rejects_bad_prefix() {
    let mut scn = ts::begin(OWNER);
    let (_ws, listing_id, _art) = setup_listing(&mut scn, vector[1, 2, 3]);
    subscribe_as(&mut scn, BOB, listing_id, PRICE, SUB_TS);

    scn.next_tx(BOB);
    let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_id);
    let sub = scn.take_from_sender<Subscription>();
    let mut clk = clock::create_for_testing(scn.ctx());
    clk.set_for_testing(SUB_TS + 50_000);
    signal_market::seal_approve(vector[9, 9, 9], &sub, &listing, &clk, scn.ctx()); // not under [1,2,3]
    abort
}

// === failure: expired subscription ===

#[test]
#[expected_failure(abort_code = signal_market::E_EXPIRED)]
fun seal_approve_rejects_expired() {
    let mut scn = ts::begin(OWNER);
    let (_ws, listing_id, _art) = setup_listing(&mut scn, vector[1, 2, 3]);
    subscribe_as(&mut scn, BOB, listing_id, PRICE, SUB_TS); // expiry = EXPIRY

    scn.next_tx(BOB);
    let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_id);
    let sub = scn.take_from_sender<Subscription>();
    let mut clk = clock::create_for_testing(scn.ctx());
    clk.set_for_testing(EXPIRY + 1); // one ms past expiry
    signal_market::seal_approve(vector[1, 2, 3], &sub, &listing, &clk, scn.ctx()); // E_EXPIRED
    abort
}

// === boundary: access at exactly expiry_ms is still allowed (locks the inclusive <=) ===
// rejects_expired covers EXPIRY+1; this covers ==EXPIRY. Together they pin the boundary:
// flipping `<=` to `<` (or `<` to `<`) would break exactly one of the two.
#[test]
fun seal_approve_allows_at_exact_expiry() {
    let mut scn = ts::begin(OWNER);
    let (_ws, listing_id, _art) = setup_listing(&mut scn, vector[1, 2, 3]);
    subscribe_as(&mut scn, BOB, listing_id, PRICE, SUB_TS); // expiry = EXPIRY

    scn.next_tx(BOB);
    {
        let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_id);
        let sub = scn.take_from_sender<Subscription>();
        let mut clk = clock::create_for_testing(scn.ctx());
        clk.set_for_testing(EXPIRY); // exactly at expiry — must still approve
        signal_market::seal_approve(vector[1, 2, 3], &sub, &listing, &clk, scn.ctx());
        clk.destroy_for_testing();
        scn.return_to_sender(sub);
        ts::return_shared(listing);
    };
    scn.end();
}

// === failure: underpayment ===

#[test]
#[expected_failure(abort_code = signal_market::E_INSUFFICIENT_PAYMENT)]
fun subscribe_rejects_underpayment() {
    let mut scn = ts::begin(OWNER);
    let (_ws, listing_id, _art) = setup_listing(&mut scn, vector[1, 2, 3]);

    scn.next_tx(BOB);
    let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_id);
    let mut treasury = ts::take_shared<Treasury>(&scn);
    let clk = clock::create_for_testing(scn.ctx());
    let pay = coin::mint_for_testing<SUI>(PRICE - 1, scn.ctx()); // 999 < 1000
    signal_market::subscribe(&listing, &mut treasury, pay, &clk, scn.ctx()); // E_INSUFFICIENT_PAYMENT
    abort
}

// === failure: listing a plaintext (non-encrypted) artifact ===

#[test]
#[expected_failure(abort_code = signal_market::E_NOT_ENCRYPTED)]
fun list_rejects_non_encrypted() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);

    scn.next_tx(ALICE);
    let art = mint_at(&mut scn, 1_000, false); // plaintext

    scn.next_tx(ALICE);
    let mcap = scn.take_from_sender<MemberCap>();
    let a = ts::take_immutable_by_id<Artifact>(&scn, art);
    signal_market::list(&mcap, &a, PRICE, PERIOD, vector[1, 2, 3], scn.ctx()); // E_NOT_ENCRYPTED
    abort
}

// === failure: listing an artifact from a different workspace ===

#[test]
#[expected_failure(abort_code = signal_market::E_WORKSPACE_MISMATCH)]
fun list_rejects_cross_workspace() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);   // ALICE's cap
    new_workspace(&mut scn, OWNER2, b"beta-lab", CAROL);   // beta artifact

    scn.next_tx(CAROL);
    let beta_art = mint_at(&mut scn, 1_000, true);

    // ALICE (workspace alpha) tries to list a beta artifact.
    scn.next_tx(ALICE);
    let mcap = scn.take_from_sender<MemberCap>();
    let a = ts::take_immutable_by_id<Artifact>(&scn, beta_art);
    signal_market::list(&mcap, &a, PRICE, PERIOD, vector[1, 2, 3], scn.ctx()); // E_WORKSPACE_MISMATCH
    abort
}

// === monkey: free listing (price 0) — fee/seller cuts are both zero ===

#[test]
fun subscribe_zero_price_free_listing() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);
    setup_treasury(&mut scn, OWNER);
    scn.next_tx(ALICE);
    let art = mint_at(&mut scn, 1_000, true);
    let listing_id = list_encrypted_priced(&mut scn, ALICE, art, vector[1, 2, 3], 0);

    subscribe_as(&mut scn, BOB, listing_id, 0, SUB_TS); // pay nothing

    scn.next_tx(BOB);
    {
        // Treasury took no cut; buyer still got a valid Subscription.
        let treasury = ts::take_shared<Treasury>(&scn);
        assert!(signal_market::treasury_value(&treasury) == 0, 0);
        ts::return_shared(treasury);
        let sub = scn.take_from_sender<Subscription>();
        assert!(signal_market::sub_expiry_ms(&sub) == EXPIRY, 1);
        scn.return_to_sender(sub);
    };
    scn.end();
}

// === monkey: empty prefix is an open namespace — any id approves (by design) ===

#[test]
fun seal_approve_empty_prefix_allows_any_id() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);
    setup_treasury(&mut scn, OWNER);
    scn.next_tx(ALICE);
    let art = mint_at(&mut scn, 1_000, true);
    let listing_id = list_encrypted(&mut scn, ALICE, art, vector[]); // empty prefix

    subscribe_as(&mut scn, BOB, listing_id, PRICE, SUB_TS);

    scn.next_tx(BOB);
    {
        let listing = ts::take_shared_by_id<SignalListing>(&scn, listing_id);
        let sub = scn.take_from_sender<Subscription>();
        let mut clk = clock::create_for_testing(scn.ctx());
        clk.set_for_testing(SUB_TS + 1);
        // arbitrary, unrelated id still passes the prefix check when prefix is empty
        signal_market::seal_approve(vector[0xFF, 0x00, 0x42], &sub, &listing, &clk, scn.ctx());
        clk.destroy_for_testing();
        scn.return_to_sender(sub);
        ts::return_shared(listing);
    };
    scn.end();
}

// === monkey: huge price — u128-widened fee math must not overflow or mis-split ===

#[test]
fun subscribe_huge_price_fee_math_safe() {
    let huge: u64 = 1_000_000_000_000_000; // 1e15 MIST, ~1e6 SUI
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);
    setup_treasury(&mut scn, OWNER);
    scn.next_tx(ALICE);
    let art = mint_at(&mut scn, 1_000, true);
    let listing_id = list_encrypted_priced(&mut scn, ALICE, art, vector[1, 2, 3], huge);

    subscribe_as(&mut scn, BOB, listing_id, huge, SUB_TS); // pay exactly

    scn.next_tx(ALICE);
    {
        // fee = 5% = 5e13; seller = 9.5e14. Sum must equal price exactly (no leak).
        let treasury = ts::take_shared<Treasury>(&scn);
        let fee = signal_market::treasury_value(&treasury);
        assert!(fee == 50_000_000_000_000, 0);
        ts::return_shared(treasury);
        let c = scn.take_from_sender<Coin<SUI>>();
        assert!(coin::value(&c) == huge - 50_000_000_000_000, 1);
        scn.return_to_sender(c);
    };
    scn.end();
}
