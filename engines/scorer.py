"""
Compliance Risk Scorer
Aggregates all engine scores into a final compliance risk score and decision.
"""
import os
import pandas as pd
from engines.structuring import StructuringEngine
from engines.velocity import VelocityEngine
from engines.network import NetworkEngine
from engines.pep import PEPEngine
from engines.jurisdiction import JurisdictionEngine
from engines.kyc import KYCEngine

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")


class ComplianceScorer:
    def __init__(self, threshold_reduction=0.0):
        self.structuring_engine = StructuringEngine(reduction_pct=threshold_reduction)
        self.velocity_engine = VelocityEngine()
        self.network_engine = NetworkEngine(max_hops=3)  # OPTIMIZED: Reduce from 5 to 3
        self.pep_engine = None
        self.jurisdiction_engine = JurisdictionEngine()
        self.kyc_engine = KYCEngine()
        self.threshold_reduction = threshold_reduction
        self._loaded = False
        self.accounts_df = None
        self.transactions_df = None
        self.pep_df = None

    def load_data(self):
        """Load all datasets."""
        self.accounts_df = pd.read_excel(os.path.join(DATA_DIR, "regshield_account_master.xlsx"))
        self.transactions_df = pd.read_excel(os.path.join(DATA_DIR, "regshield_transaction_log.xlsx"))
        self.pep_df = pd.read_excel(os.path.join(DATA_DIR, "regshield_pep_watchlist.xlsx"))

        self.pep_engine = PEPEngine(self.pep_df)
        self.network_engine.build_graph(self.transactions_df)
        self._loaded = True

    def update_threshold(self, reduction_pct):
        """Apply adaptive threshold shift (Secret Reveal #1)."""
        self.threshold_reduction = reduction_pct
        self.structuring_engine.update_threshold(reduction_pct)

    def evaluate_account(self, account_id):
        """Evaluate a single account across all engines."""
        if not self._loaded:
            self.load_data()

        # Run all engines
        structuring = self.structuring_engine.evaluate(account_id, self.transactions_df)
        velocity = self.velocity_engine.evaluate(account_id, self.transactions_df, self.accounts_df)
        network = self.network_engine.evaluate(account_id)
        pep = self.pep_engine.evaluate(account_id, self.transactions_df, self.accounts_df)
        jurisdiction = self.jurisdiction_engine.evaluate(account_id, self.transactions_df, self.accounts_df)
        kyc = self.kyc_engine.evaluate(account_id, self.transactions_df, self.accounts_df)

        # Aggregate
        total_score = (
            structuring["score"] +
            velocity["score"] +
            network["score"] +
            pep["score"] +
            jurisdiction["score"] +
            kyc["score"]
        )

        # Decision
        if total_score > 80:
            decision = "Generate STR"
        elif total_score >= 50:
            decision = "Flag for Review"
        else:
            decision = "Clear"

        # Collect all flags
        all_flags = (
            structuring["flags"] +
            velocity["flags"] +
            network["flags"] +
            pep["flags"] +
            jurisdiction["flags"] +
            kyc["flags"]
        )

        return {
            "account_id": account_id,
            "structuring_risk": structuring["score"],
            "velocity_risk": velocity["score"],
            "network_risk": network["score"],
            "pep_risk": pep["score"],
            "jurisdiction_risk": jurisdiction["score"],
            "kyc_risk": kyc["score"],
            "compliance_risk_score": total_score,
            "decision": decision,
            "flags": all_flags,
            "details": {
                "structuring": structuring["details"],
                "velocity": velocity["details"],
                "network": network["details"],
                "pep": pep["details"],
                "jurisdiction": jurisdiction["details"],
                "kyc": kyc["details"]
            }
        }

    def evaluate_all(self):
        """Evaluate all accounts."""
        if not self._loaded:
            self.load_data()

        # Build network graph ONCE for the whole evaluation
        if self.network_engine and not self.network_engine._built:
            self.network_engine.build_graph(self.transactions_df)

        results = []
        for _, acct in self.accounts_df.iterrows():
            result = self.evaluate_account(acct["Account_ID"])
            results.append(result)

        return results

    def get_summary(self, results=None):
        """Get dashboard summary stats."""
        if results is None:
            results = self.evaluate_all()

        total = len(results)
        clear = sum(1 for r in results if r["decision"] == "Clear")
        flagged = sum(1 for r in results if r["decision"] == "Flag for Review")
        str_count = sum(1 for r in results if r["decision"] == "Generate STR")
        avg_score = sum(r["compliance_risk_score"] for r in results) / max(total, 1)

        return {
            "total_accounts": total,
            "clear": clear,
            "flagged": flagged,
            "str_generated": str_count,
            "avg_risk_score": round(avg_score, 2),
            "threshold_reduction": self.threshold_reduction,
            "effective_threshold": self.structuring_engine.effective_threshold,
            "total_transactions": len(self.transactions_df) if self.transactions_df is not None else 0
        }
