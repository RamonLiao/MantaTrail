/// Artifact: a content-addressed, frozen research node in the QuantLab lineage DAG.
///
/// Design (spec v0.2 §5.2, decision C1):
/// - `mint` returns an *owned* `Artifact`; the PTB then calls
///   `transfer::public_freeze_object`, making it immutable and globally readable
///   by immutable reference (clean look-ahead check + clean LP verifier).
/// - `mint` takes NO `&Workspace` argument and only an owned `MemberCap`, so mints
///   touch zero shared state and run in parallel (the core concurrency property).
///
/// Integrity stance: the three trust-critical fields are *derived, never trusted*:
/// - `workspace_id` comes from the `MemberCap` (cannot mint into another workspace),
/// - `created_at_ms` comes from `Clock` (cannot backdate to fabricate look-ahead),
/// - `creator` comes from `ctx.sender()` (the actual signer).
/// Because a frozen artifact is permanent, all length/range validation happens at
/// mint time — bad bytes here would pollute the DAG forever.
module quantlab::artifact;

use std::string::String;
use sui::clock::Clock;
use sui::event;
use quantlab::workspace::{Self, MemberCap};

// === Kinds ===
const KIND_DATASET: u8 = 0;
const KIND_STRATEGY: u8 = 1;
const KIND_RESULT: u8 = 2;
const KIND_REVIEW: u8 = 3;
const KIND_MODEL: u8 = 4;

// === Errors (#[error] supersedes spec v0.2 §5.6 numeric scheme — see move-notes) ===
/// content_hash is not exactly 32 bytes.
#[error]
const E_HASH_LENGTH: vector<u8> = b"content_hash must be exactly 32 bytes";
/// walrus_blob_id is not exactly 32 bytes.
#[error]
const E_BLOB_ID_LENGTH: vector<u8> = b"walrus_blob_id must be exactly 32 bytes";
/// metadata exceeds 512 bytes.
#[error]
const E_METADATA_TOO_LONG: vector<u8> = b"metadata exceeds 512 bytes";
/// kind is outside the known 0..=4 range. (Spec extension — see module note.)
#[error]
const E_INVALID_KIND: vector<u8> = b"kind is outside the known 0..=4 range";

// === Constants ===
const HASH_LEN: u64 = 32;
const MAX_METADATA_BYTES: u64 = 512;

// === Objects ===

/// A frozen lineage node. `store` is required so the PTB can call
/// `public_freeze_object` after `mint` returns it.
public struct Artifact has key, store {
    id: UID,
    workspace_id: ID,
    walrus_blob_id: vector<u8>,   // 32-byte Walrus blob id
    content_hash: vector<u8>,     // 32-byte sha256 of canonical blob bytes
    kind: u8,
    creator: address,
    created_at_ms: u64,           // from Clock, NOT user input
    encrypted: bool,              // true if blob is Seal ciphertext
    seal_id: vector<u8>,          // Seal identity (empty if !encrypted)
    metadata: String,             // ≤512B JSON: name, schema hint, agent run id, seed
}

// === Events ===

public struct ArtifactCreated has copy, drop {
    workspace_id: ID,
    artifact_id: ID,
    kind: u8,
    walrus_blob_id: vector<u8>,
    content_hash: vector<u8>,
    creator: address,
    created_at_ms: u64,
    encrypted: bool,
}

// === Public API ===

/// Mint a new artifact authorized by `cap`. Returns it owned so the caller's PTB
/// can `transfer::public_freeze_object(artifact)` in the same transaction.
///
/// Aborts: `E_HASH_LENGTH`, `E_BLOB_ID_LENGTH`, `E_METADATA_TOO_LONG`,
/// `E_INVALID_KIND`. Authorization is implicit: `workspace_id` is taken from
/// `cap`, so a member can only ever mint into their own workspace.
public fun mint(
    cap: &MemberCap,
    walrus_blob_id: vector<u8>,
    content_hash: vector<u8>,
    kind: u8,
    metadata: String,
    encrypted: bool,
    seal_id: vector<u8>,
    clock: &Clock,
    ctx: &mut TxContext,
): Artifact {
    assert!(content_hash.length() == HASH_LEN, E_HASH_LENGTH);
    assert!(walrus_blob_id.length() == HASH_LEN, E_BLOB_ID_LENGTH);
    assert!(metadata.length() <= MAX_METADATA_BYTES, E_METADATA_TOO_LONG);
    assert!(kind <= KIND_MODEL, E_INVALID_KIND);

    let workspace_id = workspace::member_workspace_id(cap);
    let creator = ctx.sender();
    let created_at_ms = clock.timestamp_ms();

    let artifact = Artifact {
        id: object::new(ctx),
        workspace_id,
        walrus_blob_id,
        content_hash,
        kind,
        creator,
        created_at_ms,
        encrypted,
        seal_id,
        metadata,
    };

    event::emit(ArtifactCreated {
        workspace_id,
        artifact_id: object::id(&artifact),
        kind,
        walrus_blob_id: artifact.walrus_blob_id,
        content_hash: artifact.content_hash,
        creator,
        created_at_ms,
        encrypted,
    });

    artifact
}

// === Accessors (consumed by quantlab::lineage / quantlab::signal_market) ===

public fun workspace_id(a: &Artifact): ID { a.workspace_id }

public fun created_at_ms(a: &Artifact): u64 { a.created_at_ms }

public fun kind(a: &Artifact): u8 { a.kind }

public fun encrypted(a: &Artifact): bool { a.encrypted }

public fun seal_id(a: &Artifact): vector<u8> { a.seal_id }

public fun content_hash(a: &Artifact): vector<u8> { a.content_hash }

public fun walrus_blob_id(a: &Artifact): vector<u8> { a.walrus_blob_id }

public fun creator(a: &Artifact): address { a.creator }

// === Kind helpers (for off-chain/tests) ===

public fun kind_dataset(): u8 { KIND_DATASET }
public fun kind_strategy(): u8 { KIND_STRATEGY }
public fun kind_result(): u8 { KIND_RESULT }
public fun kind_review(): u8 { KIND_REVIEW }
public fun kind_model(): u8 { KIND_MODEL }
