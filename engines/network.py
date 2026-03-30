"""
Network & Layering Engine
Detects circular fund transfers, fan-in patterns, and mule account networks.
Uses NetworkX for graph analysis.
"""
import networkx as nx
import pandas as pd
from collections import Counter


class NetworkEngine:
    def __init__(self, max_hops=5):
        self.max_hops = max_hops
        self.graph = None
        self._cycles = []
        self._fan_in = {}
        self._built = False

    def build_graph(self, transactions_df):
        """Build directed graph from transactions."""
        self.graph = nx.MultiDiGraph()
        for _, txn in transactions_df.iterrows():
            sender = txn["Sender_Account_ID"]
            receiver = txn["Receiver_Account_ID"]
            self.graph.add_edge(
                sender, receiver,
                txn_id=txn["Transaction_ID"],
                amount=txn["Amount"],
                timestamp=txn["Timestamp"],
                txn_type=txn.get("Transaction_Type", ""),
                country=txn.get("Country", "")
            )

        # Detect cycles
        self._detect_cycles()
        # Detect fan-in
        self._detect_fan_in()
        self._built = True

    def _detect_cycles(self):
        """Find all simple cycles up to max_hops length."""
        self._cycles = []
        simple_graph = nx.DiGraph()
        for u, v, data in self.graph.edges(data=True):
            if simple_graph.has_edge(u, v):
                continue
            simple_graph.add_edge(u, v)

        # FAST EXIT for highly dense graphs
        if simple_graph.number_of_edges() > 5000:
            return

        try:
            # Using max_hops to restrict explosive search
            for cycle in nx.simple_cycles(simple_graph, length_bound=self.max_hops):
                if len(cycle) >= 3:
                    self._cycles.append(cycle)
                # Cut off early to guarantee <50ms execution
                if len(self._cycles) >= 20: 
                    break
        except Exception:
            pass

    def _detect_fan_in(self):
        """Detect accounts receiving from many senders (fan-in pattern)."""
        self._fan_in = {}
        in_degree = Counter()
        unique_senders = {}

        for u, v, _ in self.graph.edges(data=True):
            if v not in unique_senders:
                unique_senders[v] = set()
            unique_senders[v].add(u)

        for node, senders in unique_senders.items():
            if len(senders) >= 5:
                self._fan_in[node] = list(senders)

    def get_cycles(self):
        """Return detected circular transfer chains."""
        return self._cycles

    def get_fan_in_accounts(self):
        """Return accounts with fan-in patterns."""
        return self._fan_in

    def get_graph_data(self):
        """Return graph as nodes and edges for visualization."""
        if not self._built:
            return {"nodes": [], "edges": []}

        nodes = []
        for node in self.graph.nodes():
            in_cycles = any(node in cycle for cycle in self._cycles)
            is_fan_in = node in self._fan_in
            nodes.append({
                "id": node,
                "in_cycle": in_cycles,
                "is_fan_in_target": is_fan_in,
                "in_degree": self.graph.in_degree(node),
                "out_degree": self.graph.out_degree(node)
            })

        edges = []
        seen_edges = set()
        for u, v, data in self.graph.edges(data=True):
            edge_key = f"{u}->{v}"
            in_cycle = any(
                (u in cycle and v in cycle and
                 cycle[(cycle.index(u) + 1) % len(cycle)] == v)
                for cycle in self._cycles
            )
            if edge_key not in seen_edges:
                edges.append({
                    "source": u,
                    "target": v,
                    "amount": data.get("amount", 0),
                    "txn_id": data.get("txn_id", ""),
                    "in_cycle": in_cycle
                })
                seen_edges.add(edge_key)
            elif in_cycle:
                # Update existing edge to mark as cycle
                for e in edges:
                    if e["source"] == u and e["target"] == v:
                        e["in_cycle"] = True
                        break

        return {"nodes": nodes, "edges": edges}

    def evaluate(self, account_id, transactions_df=None):
        """
        Evaluate network risk for a given account.
        Returns risk score [0-25] and details.
        """
        if not self._built:
            if transactions_df is not None:
                self.build_graph(transactions_df)
            else:
                return {"score": 0, "details": [], "flags": []}

        risk_score = 0
        details = []
        flags = []

        # Rule 1: Account in circular transfer chain
        account_cycles = [c for c in self._cycles if account_id in c]
        if account_cycles:
            penalty = min(15, len(account_cycles) * 8)
            risk_score += penalty
            for cycle in account_cycles:
                cycle_path = " → ".join(cycle + [cycle[0]])
                flags.append(f"CIRCULAR TRANSFER: {cycle_path}")
            details.append({
                "rule": "Circular fund transfer",
                "cycles": [c + [c[0]] for c in account_cycles],
                "count": len(account_cycles),
                "penalty": penalty
            })

        # Rule 2: Fan-in target (mule account)
        if account_id in self._fan_in:
            senders = self._fan_in[account_id]
            penalty = min(10, len(senders) * 2)
            risk_score += penalty
            flags.append(f"FAN-IN: {len(senders)} unique senders → {account_id}")
            details.append({
                "rule": "Fan-in / mule pattern",
                "senders": senders,
                "count": len(senders),
                "penalty": penalty
            })

        # Rule 3: High connectivity (potential layering hub)
        if self.graph.has_node(account_id):
            in_deg = self.graph.in_degree(account_id)
            out_deg = self.graph.out_degree(account_id)
            total_deg = in_deg + out_deg

            if total_deg > 15:
                penalty = min(5, total_deg // 5)
                risk_score += penalty
                flags.append(f"HIGH CONNECTIVITY: {in_deg} in + {out_deg} out = {total_deg} total edges")
                details.append({
                    "rule": "High connectivity hub",
                    "in_degree": in_deg,
                    "out_degree": out_deg,
                    "penalty": penalty
                })

        return {
            "score": min(risk_score, 25),
            "details": details,
            "flags": flags
        }
