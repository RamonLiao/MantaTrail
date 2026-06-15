/// Signal market: Seal-gated subscription sales for encrypted strategy/signal IP.
///
/// Design (spec v0.2 §5.4, decision C2 — Seal on a cut-able parallel track):
/// - A seller `list`s an *encrypted* `Artifact` as a SHARED `SignalListing`. The
///   lineage proof of that artifact stays public, so buyers verify provenance
///   *before* paying — they know what they buy without seeing the plaintext.
/// - `subscribe` is the only state-mutating money path: it splits a fixed
///   `PLATFORM_BPS` cut into the shared `Treasury`, pays the remainder to the
///   seller, and mints an owned, NON-transferable `Subscription` to the buyer.
/// - `seal_approve` is what the Seal threshold key servers DRY-RUN (never execute)
///   to decide whether to release a key share. Aborting = deny. It is an `entry fun`
///   (NOT `public`): @mysten/seal builds a PTB calling it with
///   `onlyTransactionKind: true`, so `entry` is callable yet stays out of the public
///   interface — its signature/body CAN still be changed in a future compatible
///   upgrade. This supersedes the 2026-06-03 `public fun` decision (Rule 7): a
///   `public fun` policy is frozen forever and the R4 binding could not have been
///   patched in place. Live key-server check 2026-06-13: OWNED-object policy verified
///   NOT exploitable (R4 cleared) — see move-notes.md.
///
/// Integrity stance (mirrors `artifact`/`lineage`): trust-critical fields are
/// derived. `seller`/`subscriber` come from `ctx.sender()`, `workspace_id` from the
/// cap, `artifact_id` from the passed frozen artifact, `expiry_ms` from `Clock` —
/// never from caller-supplied values.
///
/// Red-team defenses (core money/access-control module):
/// - Seal bypass: `seal_approve` binds the key request to the requester
///   (`sub.subscriber == ctx.sender()`, R4 fix), `sub.listing_id == id(listing)`,
///   the `seal_id_prefix` namespace, and non-expiry — all four must hold.
/// - Subscription replay across listings: `listing_id` binding (a sub for A cannot
///   approve B).
/// - Payment skim / underpay: `assert!(value >= price)`; the split is computed in
///   Move, not trusted from the caller.
/// - Overpayment lockup: exact `price` is split out; any remainder is refunded to
///   the buyer (zero-value change is destroyed, never left as dust).
/// - Cross-workspace listing: `list` asserts `artifact.workspace_id == cap`'s and
///   `artifact.encrypted == true`.
module quantlab::signal_market;

use sui::balance::{Self, Balance};
use sui::clock::Clock;
use sui::coin::{Self, Coin};
use sui::event;
use sui::sui::SUI;
use quantlab::workspace::{Self, MemberCap};
use quantlab::artifact::{Self, Artifact};

// === Constants ===
/// Fixed platform fee, 5% (spec §5.4: governance-set in v1). Basis points of 10000.
const PLATFORM_BPS: u16 = 500;
const BPS_DENOMINATOR: u128 = 10_000;

// === Errors (#[error] supersedes spec v0.2 §5.6 numeric scheme — see move-notes) ===
/// Listing an artifact whose bytes are not Seal-encrypted.
#[error]
const E_NOT_ENCRYPTED: vector<u8> = b"artifact bytes are not Seal-encrypted";
/// Payment coin value is below the listing price.
#[error]
const E_INSUFFICIENT_PAYMENT: vector<u8> = b"payment coin value is below the listing price";
/// `seal_approve` denied: wrong listing or id outside the listing's prefix namespace.
#[error]
const E_NO_ACCESS: vector<u8> =
    b"seal access denied: wrong listing or id outside the listing prefix namespace";
/// Subscription has expired (now > expiry_ms).
#[error]
const E_EXPIRED: vector<u8> = b"subscription has expired";
/// Artifact and member cap belong to different workspaces.
#[error]
const E_WORKSPACE_MISMATCH: vector<u8> =
    b"artifact and member cap belong to different workspaces";

// === Objects ===

/// Shared platform fee sink. Funded by the `PLATFORM_BPS` cut on every subscribe.
public struct Treasury has key {
    id: UID,
    balance: Balance<SUI>,
}

/// Admin capability to drain the `Treasury`. `key`-only: cannot be `public_transfer`'d.
public struct TreasuryCap has key {
    id: UID,
}

/// Shared sale listing for an encrypted artifact. Shared (not frozen) so price could
/// be governed in v1; in MVP fields are immutable after creation.
public struct SignalListing has key {
    id: UID,
    workspace_id: ID,
    artifact_id: ID,
    seller: address,
    price: u64,                  // MIST per period
    period_ms: u64,
    platform_bps: u16,           // snapshot of PLATFORM_BPS at list time
    seal_id_prefix: vector<u8>,  // namespace for this listing's Seal identities
}

/// Proof of paid access, owned by the subscriber. `key`-only and minted directly to
/// the buyer: non-transferable, so a subscription cannot be resold or laundered.
public struct Subscription has key {
    id: UID,
    listing_id: ID,
    subscriber: address,
    expiry_ms: u64,
}

// === Events ===

public struct ListingCreated has copy, drop {
    listing_id: ID,
    workspace_id: ID,
    artifact_id: ID,
    seller: address,
    price: u64,
    period_ms: u64,
}

public struct Subscribed has copy, drop {
    listing_id: ID,
    subscriber: address,
    expiry_ms: u64,
    paid: u64,
}

// === Init ===

/// Module initializer: create the single shared `Treasury` and hand the `TreasuryCap`
/// to the publisher. Runs exactly once at publish.
fun init(ctx: &mut TxContext) {
    transfer::share_object(Treasury {
        id: object::new(ctx),
        balance: balance::zero<SUI>(),
    });
    transfer::transfer(TreasuryCap { id: object::new(ctx) }, ctx.sender());
}

// === Public API ===

/// List an encrypted artifact for subscription sale. Creates a SHARED `SignalListing`.
///
/// Aborts: `E_WORKSPACE_MISMATCH` (artifact not in cap's workspace),
/// `E_NOT_ENCRYPTED` (artifact bytes are plaintext — nothing to gate).
public fun list(
    cap: &MemberCap,
    artifact: &Artifact,
    price: u64,
    period_ms: u64,
    seal_id_prefix: vector<u8>,
    ctx: &mut TxContext,
) {
    let workspace_id = workspace::member_workspace_id(cap);
    assert!(artifact::workspace_id(artifact) == workspace_id, E_WORKSPACE_MISMATCH);
    assert!(artifact::encrypted(artifact), E_NOT_ENCRYPTED);

    let seller = ctx.sender();
    let artifact_id = object::id(artifact);
    let listing = SignalListing {
        id: object::new(ctx),
        workspace_id,
        artifact_id,
        seller,
        price,
        period_ms,
        platform_bps: PLATFORM_BPS,
        seal_id_prefix,
    };

    event::emit(ListingCreated {
        listing_id: object::id(&listing),
        workspace_id,
        artifact_id,
        seller,
        price,
        period_ms,
    });

    transfer::share_object(listing);
}

/// Pay for a subscription. Splits the platform cut into `treasury`, pays the seller,
/// refunds any overpayment, and mints a `Subscription` to the buyer.
///
/// Aborts: `E_INSUFFICIENT_PAYMENT` (coin value < price).
#[allow(lint(self_transfer))] // intentional: overpayment change is refunded to the buyer
public fun subscribe(
    listing: &SignalListing,
    treasury: &mut Treasury,
    mut pay: Coin<SUI>,
    clock: &Clock,
    ctx: &mut TxContext,
) {
    assert!(coin::value(&pay) >= listing.price, E_INSUFFICIENT_PAYMENT);

    // Split out exactly `price`; refund the remainder so overpayment never locks up.
    let mut payment = coin::split(&mut pay, listing.price, ctx);
    if (coin::value(&pay) == 0) {
        coin::destroy_zero(pay);
    } else {
        transfer::public_transfer(pay, ctx.sender());
    };

    // Fee math via u128 widening: cannot overflow (price·10000 ≪ u128 max) and the
    // result is ≤ price, so the cast back to u64 is always safe.
    let platform_fee =
        ((listing.price as u128) * (listing.platform_bps as u128) / BPS_DENOMINATOR) as u64;
    let fee_coin = coin::split(&mut payment, platform_fee, ctx);
    balance::join(&mut treasury.balance, coin::into_balance(fee_coin));
    // `payment` now holds price - platform_fee → the seller's take.
    transfer::public_transfer(payment, listing.seller);

    let subscriber = ctx.sender();
    let expiry_ms = clock.timestamp_ms() + listing.period_ms;
    let listing_id = object::id(listing);

    event::emit(Subscribed {
        listing_id,
        subscriber,
        expiry_ms,
        paid: listing.price,
    });

    transfer::transfer(
        Subscription { id: object::new(ctx), listing_id, subscriber, expiry_ms },
        subscriber,
    );
}

/// Seal access policy. Threshold key servers DRY-RUN a PTB calling this; an abort
/// denies the key share, a clean return releases it.
///
/// `entry` (not `public`): keeps it callable in a Seal key-server PTB while staying out
/// of the public interface, so its signature/body CAN be changed in a future compatible
/// upgrade. A `public fun` seal_approve is frozen forever — we could not have patched the
/// R4 binding in place (compatible upgrade rejects signature changes to public functions).
///
/// `id` is the IBE identity the buyer is decrypting under. Access requires: the requester
/// IS the subscriber, the subscription is for THIS listing, the id lives under the
/// listing's Seal prefix namespace, and the subscription has not expired.
///
/// Aborts: `E_NO_ACCESS` (wrong requester / wrong listing / id outside prefix), `E_EXPIRED`.
entry fun seal_approve(
    id: vector<u8>,
    sub: &Subscription,
    listing: &SignalListing,
    clock: &Clock,
    ctx: &TxContext,
) {
    // R4 defense-in-depth: bind the key request to the Subscription owner (canonical
    // Seal pattern). Live testnet key-server check 2026-06-13 found the OWNED-object
    // policy is ALREADY protected at the infra level — servers dry-run with
    // sender = SessionKey address and reject a non-owned Subscription input before the
    // policy runs, so the documented R4 vector is NOT exploitable. This assert holds
    // the line if Subscription ever becomes shared. See move-notes.md.
    assert!(sub.subscriber == ctx.sender(), E_NO_ACCESS);
    assert!(sub.listing_id == object::id(listing), E_NO_ACCESS);
    assert!(is_prefix(listing.seal_id_prefix, id), E_NO_ACCESS);
    assert!(clock.timestamp_ms() <= sub.expiry_ms, E_EXPIRED);
}

/// Drain the entire treasury balance into a fresh coin returned to the caller's PTB.
/// Gated by `TreasuryCap`.
public fun withdraw_all(_: &TreasuryCap, treasury: &mut Treasury, ctx: &mut TxContext): Coin<SUI> {
    let amount = balance::value(&treasury.balance);
    coin::take(&mut treasury.balance, amount, ctx)
}

// === Internal helpers ===

/// True iff `prefix` is a byte-prefix of `word`. Used to scope a listing's Seal
/// identity namespace (mirrors the canonical Seal allowlist pattern).
fun is_prefix(prefix: vector<u8>, word: vector<u8>): bool {
    let n = vector::length(&prefix);
    if (n > vector::length(&word)) return false;
    let mut i = 0;
    while (i < n) {
        if (prefix[i] != word[i]) return false;
        i = i + 1;
    };
    true
}

// === Accessors (consumed by indexer / frontend / tests) ===

public fun listing_workspace_id(l: &SignalListing): ID { l.workspace_id }
public fun listing_artifact_id(l: &SignalListing): ID { l.artifact_id }
public fun listing_seller(l: &SignalListing): address { l.seller }
public fun listing_price(l: &SignalListing): u64 { l.price }
public fun listing_period_ms(l: &SignalListing): u64 { l.period_ms }
public fun listing_platform_bps(l: &SignalListing): u16 { l.platform_bps }
public fun listing_seal_prefix(l: &SignalListing): vector<u8> { l.seal_id_prefix }

public fun sub_listing_id(s: &Subscription): ID { s.listing_id }
public fun sub_subscriber(s: &Subscription): address { s.subscriber }
public fun sub_expiry_ms(s: &Subscription): u64 { s.expiry_ms }

public fun treasury_value(t: &Treasury): u64 { balance::value(&t.balance) }

public fun platform_bps(): u16 { PLATFORM_BPS }

// === Test-only ===

#[test_only]
public fun init_for_testing(ctx: &mut TxContext) { init(ctx) }
