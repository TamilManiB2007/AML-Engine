"""
RegShield API Routes
Flask blueprint for all compliance monitoring endpoints.
"""
import os
import json
from flask import Blueprint, jsonify, request
from engines.scorer import ComplianceScorer
from engines.weighted_risk import WeightedRiskAggregator
from engines.str_generator import STRGenerator
from engines.ledger import ComplianceLedger
from engines.network import NetworkEngine
import pandas as pd

api = Blueprint("api", __name__)

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")

# Global state
scorer = ComplianceScorer()
weighted_risk = WeightedRiskAggregator()
str_generator = STRGenerator()
ledger = ComplianceLedger()
evaluation_results = []
is_evaluated = False

# Bank OS V2 State
cases_db = {}  # case_id -> case details
audit_log = [] # global audit trail events


def ensure_loaded():
    global is_evaluated
    if not scorer._loaded:
        scorer.load_data()
    if not weighted_risk._loaded:
        weighted_risk.load_data()


@api.route("/api/dashboard", methods=["GET"])
def dashboard():
    """Summary stats for dashboard."""
    global evaluation_results, is_evaluated
    ensure_loaded()

    if not is_evaluated:
        evaluation_results = scorer.evaluate_all()
        str_generator.generate_all(evaluation_results, scorer.accounts_df, scorer.transactions_df)
        ledger.clear()
        ledger.add_batch(evaluation_results)
        is_evaluated = True

    summary = scorer.get_summary(evaluation_results)
    summary["str_reports_count"] = len(str_generator.get_reports())
    summary["ledger_entries"] = len(ledger.entries)

    # Risk distribution
    risk_dist = {"low": 0, "medium": 0, "high": 0, "critical": 0}
    for r in evaluation_results:
        score = r["compliance_risk_score"]
        if score < 30:
            risk_dist["low"] += 1
        elif score < 50:
            risk_dist["medium"] += 1
        elif score < 80:
            risk_dist["high"] += 1
        else:
            risk_dist["critical"] += 1

    summary["risk_distribution"] = risk_dist

    # Top risk engines
    engine_totals = {
        "structuring": sum(r["structuring_risk"] for r in evaluation_results),
        "velocity": sum(r["velocity_risk"] for r in evaluation_results),
        "network": sum(r["network_risk"] for r in evaluation_results),
        "pep": sum(r["pep_risk"] for r in evaluation_results),
        "jurisdiction": sum(r["jurisdiction_risk"] for r in evaluation_results),
        "kyc": sum(r["kyc_risk"] for r in evaluation_results),
    }
    summary["engine_totals"] = engine_totals

    return jsonify(summary)


@api.route("/api/evaluate", methods=["POST"])
def evaluate():
    """Run full evaluation on all accounts."""
    global evaluation_results, is_evaluated
    ensure_loaded()

    evaluation_results = scorer.evaluate_all()
    str_generator.generate_all(evaluation_results, scorer.accounts_df, scorer.transactions_df)
    ledger.clear()
    ledger.add_batch(evaluation_results)
    
    # Auto-generate cases for flagged accounts
    _populate_initial_cases()
    is_evaluated = True

    summary = scorer.get_summary(evaluation_results)
    return jsonify({
        "status": "success",
        "summary": summary,
        "total_evaluated": len(evaluation_results)
    })

def _populate_initial_cases():
    global cases_db, audit_log
    cases_db = {}
    from datetime import datetime
    now_str = datetime.now().isoformat()
    audit_log.append({"timestamp": now_str, "user": "SYSTEM", "action": "INITIALIZED_CASES", "details": "Generated default cases from evaluation."})
    case_counter = 1
    for r in evaluation_results:
        if r["decision"] in ["Generate STR", "Flag for Review"]:
            cid = f"CASE-{str(case_counter).zfill(4)}"
            cases_db[r["account_id"]] = {
                "case_id": cid,
                "account_id": r["account_id"],
                "status": "Open",
                "assignee": "Unassigned",
                "risk_score": r["compliance_risk_score"],
                "decision": r["decision"],
                "notes": []
            }
            case_counter += 1


@api.route("/api/transactions", methods=["GET"])
def transactions():
    """All accounts with risk scores."""
    global evaluation_results, is_evaluated
    ensure_loaded()

    if not is_evaluated:
        evaluation_results = scorer.evaluate_all()
        str_generator.generate_all(evaluation_results, scorer.accounts_df, scorer.transactions_df)
        ledger.clear()
        ledger.add_batch(evaluation_results)
        is_evaluated = True

    # Optional filter
    decision_filter = request.args.get("decision", None)
    min_score = request.args.get("min_score", None)

    results = evaluation_results
    if decision_filter:
        results = [r for r in results if r["decision"] == decision_filter]
    if min_score:
        results = [r for r in results if r["compliance_risk_score"] >= int(min_score)]

    # Sort by score descending
    results = sorted(results, key=lambda x: x["compliance_risk_score"], reverse=True)

    # Add account details
    enriched = []
    for r in results:
        acct = scorer.accounts_df[scorer.accounts_df["Account_ID"] == r["account_id"]]
        acct_info = {}
        if not acct.empty:
            acct_row = acct.iloc[0]
            acct_info = {
                "country": str(acct_row.get("Country", "")),
                "kyc_status": str(acct_row.get("KYC_Status", "")),
                "is_pep": bool(acct_row.get("Is_PEP", False)),
                "account_type": str(acct_row.get("Account_Type", "")),
                "declared_income": float(acct_row.get("Declared_Income", 0)),
                "account_status": str(acct_row.get("Account_Status", ""))
            }
        enriched.append({**r, "account_info": acct_info})

    return jsonify(enriched)


@api.route("/api/network-graph", methods=["GET"])
def network_graph():
    """Nodes and edges for D3.js network visualization."""
    ensure_loaded()

    if not scorer.network_engine._built:
        scorer.network_engine.build_graph(scorer.transactions_df)

    graph_data = scorer.network_engine.get_graph_data()

    # Enrich nodes with account info
    for node in graph_data["nodes"]:
        acct = scorer.accounts_df[scorer.accounts_df["Account_ID"] == node["id"]]
        if not acct.empty:
            acct_row = acct.iloc[0]
            node["country"] = str(acct_row.get("Country", ""))
            node["is_pep"] = bool(acct_row.get("Is_PEP", False))
            node["risk_category"] = str(acct_row.get("Risk_Category", ""))
            node["account_type"] = str(acct_row.get("Account_Type", ""))
            node["kyc_status"] = str(acct_row.get("KYC_Status", ""))

    # Add cycle info
    cycles = scorer.network_engine.get_cycles()
    graph_data["cycles"] = [c + [c[0]] for c in cycles]
    graph_data["fan_in_accounts"] = scorer.network_engine.get_fan_in_accounts()

    return jsonify(graph_data)


@api.route("/api/str-reports", methods=["GET"])
def str_reports():
    """All generated STR reports."""
    global is_evaluated
    ensure_loaded()

    if not is_evaluated:
        evaluation_results_local = scorer.evaluate_all()
        str_generator.generate_all(evaluation_results_local, scorer.accounts_df, scorer.transactions_df)

    return jsonify(str_generator.get_reports())


@api.route("/api/ledger", methods=["GET"])
def get_ledger():
    """Immutable ledger entries."""
    limit = int(request.args.get("limit", 100))
    offset = int(request.args.get("offset", 0))
    entries = ledger.get_entries(limit=limit, offset=offset)
    return jsonify({
        "entries": entries,
        "total": len(ledger.entries),
        "limit": limit,
        "offset": offset
    })


@api.route("/api/verify-ledger", methods=["POST"])
def verify_ledger():
    """Verify ledger integrity."""
    result = ledger.verify_integrity()
    return jsonify(result)


@api.route("/api/weighted-risk", methods=["GET"])
def get_weighted_risk():
    """Weighted risk scores for all accounts."""
    ensure_loaded()
    results = weighted_risk.evaluate_all()

    # Sort by score descending
    results = sorted(results, key=lambda x: x["weighted_risk_score"], reverse=True)

    # Enrich
    for r in results:
        acct = scorer.accounts_df[scorer.accounts_df["Account_ID"] == r["account_id"]]
        if not acct.empty:
            acct_row = acct.iloc[0]
            r["country"] = str(acct_row.get("Country", ""))
            r["account_type"] = str(acct_row.get("Account_Type", ""))

    summary = {
        "total_accounts": len(results),
        "gated_accounts": sum(1 for r in results if r["is_gated"]),
        "avg_score": round(sum(r["weighted_risk_score"] for r in results) / max(len(results), 1), 2),
        "gate_threshold": weighted_risk.gate_threshold,
        "gate_limit": weighted_risk.gate_limit
    }

    return jsonify({"results": results, "summary": summary})


@api.route("/api/update-threshold", methods=["POST"])
def update_threshold():
    """Apply adaptive regulatory threshold shift (Secret Reveal #1)."""
    global evaluation_results, is_evaluated
    ensure_loaded()

    data = request.get_json() or {}
    reduction_pct = data.get("reduction_pct", 0.30)

    # Update threshold
    scorer.update_threshold(reduction_pct)

    # Re-evaluate everything
    evaluation_results = scorer.evaluate_all()
    str_generator.generate_all(evaluation_results, scorer.accounts_df, scorer.transactions_df)
    ledger.clear()
    ledger.add_batch(evaluation_results)
    is_evaluated = True

    summary = scorer.get_summary(evaluation_results)
    new_strs = [r for r in evaluation_results if r["decision"] == "Generate STR"]

    return jsonify({
        "status": "success",
        "message": f"Threshold reduced by {reduction_pct*100:.0f}%",
        "new_effective_threshold": scorer.structuring_engine.effective_threshold,
        "summary": summary,
        "newly_flagged_str": len(new_strs)
    })


@api.route("/api/account/<account_id>", methods=["GET"])
def account_detail(account_id):
    """Detailed evaluation for a single account."""
    ensure_loaded()

    result = scorer.evaluate_account(account_id)
    wr = weighted_risk.evaluate_account(account_id)

    # Get transactions
    txns = scorer.transactions_df[
        (scorer.transactions_df["Sender_Account_ID"] == account_id) |
        (scorer.transactions_df["Receiver_Account_ID"] == account_id)
    ].to_dict("records")

    # Account info
    acct = scorer.accounts_df[scorer.accounts_df["Account_ID"] == account_id]
    acct_info = acct.iloc[0].to_dict() if not acct.empty else {}
    # Convert numpy types
    for k, v in acct_info.items():
        if hasattr(v, 'item'):
            acct_info[k] = v.item()

    return jsonify({
        "compliance": result,
        "weighted_risk": wr,
        "account_info": acct_info,
        "transactions": [{k: (v.item() if hasattr(v, 'item') else v) for k, v in t.items()} for t in txns[:50]],
        "case_info": cases_db.get(account_id, None)
    })


@api.route("/api/cases", methods=["GET"])
def get_cases():
    """Return all active cases"""
    ensure_loaded()
    global is_evaluated, evaluation_results
    if not is_evaluated:
        # Instead of calling evaluate(), run the evaluation logic
        evaluation_results = scorer.evaluate_all()
        str_generator.generate_all(evaluation_results, scorer.accounts_df, scorer.transactions_df)
        ledger.clear()
        ledger.add_batch(evaluation_results)
        _populate_initial_cases()
        is_evaluated = True
        
    return jsonify(list(cases_db.values()))


@api.route("/api/case/<account_id>/action", methods=["POST"])
def case_action(account_id):
    """Risk-based action (Freeze, Escalate, Approve)"""
    data = request.get_json() or {}
    action = data.get("action")
    user = data.get("user", "AML Analyst L1")
    
    case = cases_db.get(account_id)
    if not case:
        case = {
            "case_id": f"CASE-MANUAL-{account_id}",
            "account_id": account_id,
            "status": "Open",
            "assignee": user,
            "risk_score": 0,
            "decision": "Manual Override",
            "notes": []
        }
        cases_db[account_id] = case

    if action == "FREEZE":
        case["status"] = "Frozen"
        log_msg = f"Account {account_id} instantly frozen."
    elif action == "ESCALATE":
        case["status"] = "Escalated to L2"
        log_msg = f"Case escalated to L2 Manager."
    elif action == "CLEAR":
        case["status"] = "Closed (False Positive)"
        log_msg = f"Account marked as False Positive. Case Closed."
    else:
        log_msg = f"Generic action performed: {action}"

    audit_log.append({"timestamp": pd.Timestamp.now().isoformat(), "user": user, "action": action, "details": log_msg, "account": account_id})
    return jsonify({"status": "success", "message": log_msg, "case": case})


@api.route("/api/case/<account_id>/feedback", methods=["POST"])
def case_feedback(account_id):
    """Self-Learning system mock feedback"""
    data = request.get_json() or {}
    feedback_type = data.get("type", "fraud")
    
    audit_log.append({
        "timestamp": pd.Timestamp.now().isoformat(), 
        "user": data.get("user", "AML Analyst L1"), 
        "action": "ML_FEEDBACK", 
        "details": f"Provided {feedback_type.upper()} feedback to ML model for account {account_id}.", 
        "account": account_id
    })
    return jsonify({"status": "success", "message": "Feedback ingested. Model recalibrating..."})


@api.route("/api/audit", methods=["GET"])
def get_audit_log():
    """Return full immutable audit trail"""
    return jsonify(audit_log[::-1])  # newest first

