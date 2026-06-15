/// Workspace: the governance root and indexer anchor for a QuantLab research team.
///
/// Design (spec v0.2 §5.1, decision C1):
/// - `Workspace` is a SHARED object but is mutated ONLY on membership changes,
///   never on artifact/edge mint. Mints use an owned `MemberCap` and touch no
///   shared state, so they run in parallel with zero write contention.
/// - `OwnerCap` / `MemberCap` are `key`-only (no `store`) so they cannot be moved
///   by `public_transfer`, preventing capability laundering.
///
/// Revocation limitation (honest note): Sui cannot delete another account's owned
/// object, so an owner CANNOT force-revoke a non-cooperative member's `MemberCap`.
/// A member can voluntarily `renounce_member`. This is an accepted residual risk
/// (threat-model R1): a workspace's members are trusted collaborators, and artifact
/// *content* is independently hash-verified (R2), so a rogue member can only add
/// junk lineage nodes (filtered off-chain by the indexer), never forge content.
module quantlab::workspace;

use std::string::String;
use sui::clock::Clock;
use sui::event;

// === Errors ===
/// Capability does not belong to the passed workspace.
#[error]
const E_CAP_WORKSPACE_MISMATCH: vector<u8> =
    b"capability does not belong to the passed workspace";

// === Objects ===

/// Shared governance root. Mutated only on membership changes.
public struct Workspace has key {
    id: UID,
    owner: address,
    name: String,
    member_count: u64,
    created_at_ms: u64,
}

/// Admin capability. `key`-only: cannot be `public_transfer`'d.
public struct OwnerCap has key {
    id: UID,
    workspace_id: ID,
}

/// Write capability granting artifact/edge mint rights. `key`-only.
public struct MemberCap has key {
    id: UID,
    workspace_id: ID,
    member: address,
}

// === Events ===

public struct WorkspaceCreated has copy, drop {
    workspace_id: ID,
    owner: address,
    name: String,
    created_at_ms: u64,
}

public struct MemberChanged has copy, drop {
    workspace_id: ID,
    member: address,
    added: bool,
}

// === Entry / public API ===

/// Create a new workspace. Shares the `Workspace` and transfers an `OwnerCap`
/// to the caller, who becomes the sole owner and first member-capable admin.
public fun create(name: String, clock: &Clock, ctx: &mut TxContext) {
    let owner = ctx.sender();
    let workspace = Workspace {
        id: object::new(ctx),
        owner,
        name,
        member_count: 0,
        created_at_ms: clock.timestamp_ms(),
    };
    let workspace_id = object::id(&workspace);

    event::emit(WorkspaceCreated {
        workspace_id,
        owner,
        name: workspace.name,
        created_at_ms: workspace.created_at_ms,
    });

    transfer::transfer(
        OwnerCap { id: object::new(ctx), workspace_id },
        owner,
    );
    transfer::share_object(workspace);
}

/// Owner grants a `MemberCap` to `recipient`, allowing them to mint artifacts/edges.
public fun grant_member(
    cap: &OwnerCap,
    workspace: &mut Workspace,
    recipient: address,
    ctx: &mut TxContext,
) {
    assert!(cap.workspace_id == object::id(workspace), E_CAP_WORKSPACE_MISMATCH);

    workspace.member_count = workspace.member_count + 1;

    event::emit(MemberChanged {
        workspace_id: cap.workspace_id,
        member: recipient,
        added: true,
    });

    transfer::transfer(
        MemberCap { id: object::new(ctx), workspace_id: cap.workspace_id, member: recipient },
        recipient,
    );
}

/// A member voluntarily relinquishes (destroys) their own `MemberCap`.
/// This is the only on-chain revocation path (see module-level note).
public fun renounce_member(cap: MemberCap, workspace: &mut Workspace) {
    assert!(cap.workspace_id == object::id(workspace), E_CAP_WORKSPACE_MISMATCH);

    // Saturating-safe: member_count tracks grants; renounce can only follow a grant.
    if (workspace.member_count > 0) {
        workspace.member_count = workspace.member_count - 1;
    };

    event::emit(MemberChanged {
        workspace_id: cap.workspace_id,
        member: cap.member,
        added: false,
    });

    let MemberCap { id, workspace_id: _, member: _ } = cap;
    id.delete();
}

// === Accessors (consumed by quantlab::artifact / quantlab::lineage / signal_market) ===

/// Workspace this member cap authorizes writes to.
public fun member_workspace_id(cap: &MemberCap): ID { cap.workspace_id }

/// Address the member cap was granted to.
public fun member_addr(cap: &MemberCap): address { cap.member }

/// Workspace this owner cap administers.
public fun owner_workspace_id(cap: &OwnerCap): ID { cap.workspace_id }

public fun member_count(workspace: &Workspace): u64 { workspace.member_count }

public fun owner(workspace: &Workspace): address { workspace.owner }

// === Test-only ===

#[test_only]
public fun test_member(cap: &MemberCap): address { cap.member }
