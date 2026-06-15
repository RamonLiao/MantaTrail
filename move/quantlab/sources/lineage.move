/// Lineage: directed, frozen provenance edges of the QuantLab DAG.
///
/// Design (spec v0.2 §5.3, decision C1 / guarantee G2):
/// - `add_edge` returns an *owned* `LineageEdge`; the PTB then calls
///   `transfer::public_freeze_object`, making the edge immutable and globally
///   readable. Many-to-one provenance (a result with dataset + strategy parents)
///   is two `add_edge` calls in the same PTB.
/// - Both endpoints are passed by IMMUTABLE reference — legal precisely because
///   `Artifact`s are frozen after mint. Reading two frozen parents + an owned
///   `MemberCap` touches zero shared state, so edge creation runs in parallel.
///
/// Integrity stance (mirrors `artifact`): the trust-critical fields are derived,
/// never trusted. `workspace_id` comes from the cap, `from_artifact`/`to_artifact`
/// are object ids of the passed (frozen) artifacts, and `created_at_ms` comes from
/// `Clock`. The temporal guard (`from.created_at_ms < to.created_at_ms`) is the
/// look-ahead-bias defense (G2): a child can never depend on a parent born later.
/// Because the comparison is strict, it also rejects self-loops and any
/// equal-timestamp pair, so no edge set can ever close a cycle — DAG-ness for free.
/// A frozen edge is permanent, so `transform_kind` is range-checked at mint.
module quantlab::lineage;

use sui::clock::Clock;
use sui::event;
use quantlab::workspace::{Self, MemberCap};
use quantlab::artifact::{Self, Artifact};

// === Transform kinds ===
const TF_INGESTION: u8 = 0;
const TF_BACKTEST: u8 = 1;
const TF_REVIEW: u8 = 2;
const TF_ITERATION: u8 = 3;

// === Errors (#[error] supersedes spec v0.2 §5.6 numeric scheme — see move-notes) ===
/// `from`/`to` artifact or the cap belong to different workspaces.
#[error]
const E_WORKSPACE_MISMATCH: vector<u8> =
    b"from/to artifact or cap belong to different workspaces";
/// parent is not strictly older than child (look-ahead guard; also blocks self-loops).
#[error]
const E_TEMPORAL_ORDER: vector<u8> =
    b"parent artifact must be strictly older than child (look-ahead guard)";
/// transform_kind is outside the known 0..=3 range. (Spec extension — see module note.)
#[error]
const E_INVALID_TRANSFORM_KIND: vector<u8> =
    b"transform_kind is outside the known 0..=3 range";

// === Objects ===

/// A frozen provenance edge `from_artifact -> to_artifact`. `store` is required so
/// the PTB can `public_freeze_object` after `add_edge` returns it.
public struct LineageEdge has key, store {
    id: UID,
    workspace_id: ID,
    from_artifact: ID,
    to_artifact: ID,
    transform_kind: u8,
    created_at_ms: u64,           // from Clock, NOT user input
}

// === Events ===

public struct LineageEdgeCreated has copy, drop {
    workspace_id: ID,
    edge_id: ID,
    from_artifact: ID,
    to_artifact: ID,
    transform_kind: u8,
    created_at_ms: u64,
}

// === Public API ===

/// Create a lineage edge `from -> to` authorized by `cap`. Returns it owned so the
/// caller's PTB can `transfer::public_freeze_object(edge)` in the same transaction.
///
/// Aborts: `E_WORKSPACE_MISMATCH` (cap/from/to not all same workspace),
/// `E_TEMPORAL_ORDER` (parent not strictly older than child — blocks look-ahead and
/// self-loops), `E_INVALID_TRANSFORM_KIND`.
public fun add_edge(
    cap: &MemberCap,
    from: &Artifact,
    to: &Artifact,
    transform_kind: u8,
    clock: &Clock,
    ctx: &mut TxContext,
): LineageEdge {
    let workspace_id = workspace::member_workspace_id(cap);
    assert!(artifact::workspace_id(from) == workspace_id, E_WORKSPACE_MISMATCH);
    assert!(artifact::workspace_id(to) == workspace_id, E_WORKSPACE_MISMATCH);
    assert!(
        artifact::created_at_ms(from) < artifact::created_at_ms(to),
        E_TEMPORAL_ORDER,
    );
    assert!(transform_kind <= TF_ITERATION, E_INVALID_TRANSFORM_KIND);

    let from_artifact = object::id(from);
    let to_artifact = object::id(to);
    let created_at_ms = clock.timestamp_ms();

    let edge = LineageEdge {
        id: object::new(ctx),
        workspace_id,
        from_artifact,
        to_artifact,
        transform_kind,
        created_at_ms,
    };

    event::emit(LineageEdgeCreated {
        workspace_id,
        edge_id: object::id(&edge),
        from_artifact,
        to_artifact,
        transform_kind,
        created_at_ms,
    });

    edge
}

// === Accessors ===

public fun workspace_id(e: &LineageEdge): ID { e.workspace_id }

public fun from_artifact(e: &LineageEdge): ID { e.from_artifact }

public fun to_artifact(e: &LineageEdge): ID { e.to_artifact }

public fun transform_kind(e: &LineageEdge): u8 { e.transform_kind }

public fun created_at_ms(e: &LineageEdge): u64 { e.created_at_ms }

// === Transform-kind helpers (for off-chain/tests) ===

public fun tf_ingestion(): u8 { TF_INGESTION }
public fun tf_backtest(): u8 { TF_BACKTEST }
public fun tf_review(): u8 { TF_REVIEW }
public fun tf_iteration(): u8 { TF_ITERATION }
