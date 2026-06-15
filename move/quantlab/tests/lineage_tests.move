#[test_only]
module quantlab::lineage_tests;

use quantlab::lineage::Self;
use quantlab::artifact::{Self, Artifact};
use quantlab::workspace::{Self, Workspace, OwnerCap, MemberCap};
use std::string;
use sui::clock;
use sui::test_scenario as ts;

const OWNER: address = @0xA;
const ALICE: address = @0xB;
const BOB: address = @0xC;
const OWNER2: address = @0xD;

// === helpers ===

fun fill(n: u64, b: u8): vector<u8> {
    let mut v = vector[];
    let mut i = 0;
    while (i < n) { v.push_back(b); i = i + 1; };
    v
}

/// Create a workspace owned by `owner` and grant `member` a MemberCap. Returns the
/// workspace ID. Uses a distinct `owner` per workspace so `take_from_sender<OwnerCap>`
/// stays unambiguous, and resolves the (possibly multiple) shared Workspace by the ID
/// reported in this tx's effects.
fun new_workspace(scn: &mut ts::Scenario, owner: address, name: vector<u8>, member: address): ID {
    scn.next_tx(owner); // create must run as `owner` so the OwnerCap lands on them
    let clk = clock::create_for_testing(scn.ctx());
    workspace::create(string::utf8(name), &clk, scn.ctx());
    clk.destroy_for_testing();

    let eff = scn.next_tx(owner);
    let ws_id = eff.shared()[0]; // the Workspace shared in this tx
    let cap = scn.take_from_sender<OwnerCap>();
    let mut ws = ts::take_shared_by_id<Workspace>(scn, ws_id);
    workspace::grant_member(&cap, &mut ws, member, scn.ctx());
    ts::return_shared(ws);
    scn.return_to_sender(cap);
    ws_id
}

/// As `member`, mint a dataset artifact stamped at `ts_ms`, freeze it, return its ID.
/// Caller must already be in a tx sent by `member`.
fun mint_frozen_at(scn: &mut ts::Scenario, ts_ms: u64): ID {
    let mcap = scn.take_from_sender<MemberCap>();
    let mut clk = clock::create_for_testing(scn.ctx());
    clk.set_for_testing(ts_ms);
    let a = artifact::mint(
        &mcap,
        fill(32, 0xBB),
        fill(32, 0xAA),
        artifact::kind_dataset(),
        string::utf8(b"{}"),
        false,
        vector[],
        &clk,
        scn.ctx(),
    );
    let id = object::id(&a);
    transfer::public_freeze_object(a);
    clk.destroy_for_testing();
    scn.return_to_sender(mcap);
    id
}

// === happy path ===

#[test]
fun add_edge_links_parent_to_child() {
    let mut scn = ts::begin(OWNER);
    let ws_id = new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);

    scn.next_tx(ALICE);
    let parent = mint_frozen_at(&mut scn, 1_000);
    scn.next_tx(ALICE);
    let child = mint_frozen_at(&mut scn, 2_000);

    scn.next_tx(ALICE);
    {
        let mcap = scn.take_from_sender<MemberCap>();
        let from = ts::take_immutable_by_id<Artifact>(&scn, parent);
        let to = ts::take_immutable_by_id<Artifact>(&scn, child);
        let clk = clock::create_for_testing(scn.ctx());

        let edge = lineage::add_edge(
            &mcap, &from, &to, lineage::tf_backtest(), &clk, scn.ctx(),
        );
        assert!(lineage::workspace_id(&edge) == ws_id, 0);
        assert!(lineage::from_artifact(&edge) == parent, 1);
        assert!(lineage::to_artifact(&edge) == child, 2);
        assert!(lineage::transform_kind(&edge) == lineage::tf_backtest(), 3);
        transfer::public_freeze_object(edge);

        clk.destroy_for_testing();
        ts::return_immutable(from);
        ts::return_immutable(to);
        scn.return_to_sender(mcap);
    };
    scn.end();
}

// === failure: look-ahead (parent newer than child) ===

#[test]
#[expected_failure(abort_code = lineage::E_TEMPORAL_ORDER)]
fun add_edge_rejects_backdated_parent() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);

    scn.next_tx(ALICE);
    let parent = mint_frozen_at(&mut scn, 5_000); // newer
    scn.next_tx(ALICE);
    let child = mint_frozen_at(&mut scn, 2_000);  // older → look-ahead

    scn.next_tx(ALICE);
    let mcap = scn.take_from_sender<MemberCap>();
    let from = ts::take_immutable_by_id<Artifact>(&scn, parent);
    let to = ts::take_immutable_by_id<Artifact>(&scn, child);
    let clk = clock::create_for_testing(scn.ctx());
    let edge = lineage::add_edge(&mcap, &from, &to, lineage::tf_backtest(), &clk, scn.ctx());
    transfer::public_freeze_object(edge); // unreachable
    abort
}

// === failure: self-loop / equal timestamp (strict < guard) ===

#[test]
#[expected_failure(abort_code = lineage::E_TEMPORAL_ORDER)]
fun add_edge_rejects_equal_timestamp() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);

    scn.next_tx(ALICE);
    let a = mint_frozen_at(&mut scn, 3_000);
    scn.next_tx(ALICE);
    let b = mint_frozen_at(&mut scn, 3_000); // same ts → not strictly older

    scn.next_tx(ALICE);
    let mcap = scn.take_from_sender<MemberCap>();
    let from = ts::take_immutable_by_id<Artifact>(&scn, a);
    let to = ts::take_immutable_by_id<Artifact>(&scn, b);
    let clk = clock::create_for_testing(scn.ctx());
    let edge = lineage::add_edge(&mcap, &from, &to, lineage::tf_backtest(), &clk, scn.ctx());
    transfer::public_freeze_object(edge); // unreachable
    abort
}

// === failure: cross-workspace edge ===

#[test]
#[expected_failure(abort_code = lineage::E_WORKSPACE_MISMATCH)]
fun add_edge_rejects_cross_workspace() {
    let mut scn = ts::begin(OWNER);
    // Workspace alpha → ALICE; workspace beta → BOB.
    new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);
    scn.next_tx(ALICE);
    let alpha_parent = mint_frozen_at(&mut scn, 1_000);

    new_workspace(&mut scn, OWNER2, b"beta-lab", BOB);
    scn.next_tx(BOB);
    let beta_child = mint_frozen_at(&mut scn, 2_000);

    // ALICE's cap (workspace alpha) tries to link a beta artifact.
    scn.next_tx(ALICE);
    let mcap = scn.take_from_sender<MemberCap>();
    let from = ts::take_immutable_by_id<Artifact>(&scn, alpha_parent);
    let to = ts::take_immutable_by_id<Artifact>(&scn, beta_child);
    let clk = clock::create_for_testing(scn.ctx());
    let edge = lineage::add_edge(&mcap, &from, &to, lineage::tf_backtest(), &clk, scn.ctx());
    transfer::public_freeze_object(edge); // unreachable
    abort
}

// === failure: invalid transform kind ===

#[test]
#[expected_failure(abort_code = lineage::E_INVALID_TRANSFORM_KIND)]
fun add_edge_rejects_unknown_transform_kind() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn, OWNER, b"alpha-lab", ALICE);

    scn.next_tx(ALICE);
    let parent = mint_frozen_at(&mut scn, 1_000);
    scn.next_tx(ALICE);
    let child = mint_frozen_at(&mut scn, 2_000);

    scn.next_tx(ALICE);
    let mcap = scn.take_from_sender<MemberCap>();
    let from = ts::take_immutable_by_id<Artifact>(&scn, parent);
    let to = ts::take_immutable_by_id<Artifact>(&scn, child);
    let clk = clock::create_for_testing(scn.ctx());
    let edge = lineage::add_edge(&mcap, &from, &to, 4, &clk, scn.ctx()); // 4 past TF_ITERATION
    transfer::public_freeze_object(edge); // unreachable
    abort
}
