#[test_only]
module quantlab::workspace_tests;

use quantlab::workspace::{Self, Workspace, OwnerCap, MemberCap};
use std::string;
use sui::clock;
use sui::test_scenario as ts;

const OWNER: address = @0xA;
const ALICE: address = @0xB;

// Builds a workspace owned by OWNER and returns nothing; objects live in the scenario.
fun new_workspace(scn: &mut ts::Scenario) {
    let clk = clock::create_for_testing(scn.ctx());
    workspace::create(string::utf8(b"alpha-lab"), &clk, scn.ctx());
    clk.destroy_for_testing();
}

#[test]
fun create_shares_workspace_and_gives_owner_cap() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn);

    scn.next_tx(OWNER);
    {
        let ws = scn.take_shared<Workspace>();
        let cap = scn.take_from_sender<OwnerCap>();

        assert!(workspace::owner(&ws) == OWNER, 0);
        assert!(workspace::member_count(&ws) == 0, 1);
        // OwnerCap is scoped to this exact workspace.
        assert!(workspace::owner_workspace_id(&cap) == object::id(&ws), 2);

        scn.return_to_sender(cap);
        ts::return_shared(ws);
    };
    scn.end();
}

#[test]
fun grant_member_mints_cap_and_bumps_count() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn);

    scn.next_tx(OWNER);
    {
        let cap = scn.take_from_sender<OwnerCap>();
        let mut ws = scn.take_shared<Workspace>();
        workspace::grant_member(&cap, &mut ws, ALICE, scn.ctx());
        assert!(workspace::member_count(&ws) == 1, 0);
        ts::return_shared(ws);
        scn.return_to_sender(cap);
    };

    // Alice now holds a MemberCap scoped to the workspace.
    scn.next_tx(ALICE);
    {
        let mcap = scn.take_from_sender<MemberCap>();
        assert!(workspace::member_addr(&mcap) == ALICE, 1);
        scn.return_to_sender(mcap);
    };
    scn.end();
}

#[test]
fun renounce_member_destroys_cap_and_decrements() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn);

    scn.next_tx(OWNER);
    {
        let cap = scn.take_from_sender<OwnerCap>();
        let mut ws = scn.take_shared<Workspace>();
        workspace::grant_member(&cap, &mut ws, ALICE, scn.ctx());
        ts::return_shared(ws);
        scn.return_to_sender(cap);
    };

    scn.next_tx(ALICE);
    {
        let mcap = scn.take_from_sender<MemberCap>();
        let mut ws = scn.take_shared<Workspace>();
        workspace::renounce_member(mcap, &mut ws);
        assert!(workspace::member_count(&ws) == 0, 0);
        ts::return_shared(ws);
    };
    scn.end();
}

#[test]
#[expected_failure(abort_code = workspace::E_CAP_WORKSPACE_MISMATCH)]
fun grant_with_foreign_owner_cap_aborts() {
    let mut scn = ts::begin(OWNER);
    new_workspace(&mut scn); // workspace #1
    new_workspace(&mut scn); // workspace #2

    scn.next_tx(OWNER);
    {
        let cap1 = scn.take_from_sender<OwnerCap>();
        let mut ws_a = scn.take_shared<Workspace>();
        let mut ws_b = scn.take_shared<Workspace>();

        // Apply cap1 to whichever workspace it does NOT belong to → abort.
        let mismatched = if (workspace::owner_workspace_id(&cap1) == object::id(&ws_a)) {
            &mut ws_b
        } else {
            &mut ws_a
        };
        workspace::grant_member(&cap1, mismatched, ALICE, scn.ctx());

        abort // unreachable; keeps the block well-typed
    }
}
