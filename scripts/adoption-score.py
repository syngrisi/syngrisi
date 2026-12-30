"""Score completed local predictions separately from inference."""
import csv
import json
import statistics
import sys
from collections import Counter
from math import ceil


def score(truth, path):
    with open(path, encoding="utf-8") as source:
        rows = [json.loads(line) for line in source]
    if len(rows) != len(truth) or {row["id"] for row in rows} != truth.keys():
        raise ValueError("Expected exactly one prediction per case")
    model, = {row["model"] for row in rows}
    counts = Counter((truth[row["id"]], row["prediction"]) for row in rows)
    if any(label not in ("defect", "non_defect", "uncertain") for _, label in counts):
        raise ValueError("Unexpected prediction")
    times = sorted(row["ms"] for row in rows)
    correct = sum(count for (actual, label), count in counts.items() if actual == label)
    return dict(model=model, correct=correct, accuracy_pct=100 * correct / len(rows),
                detected=counts["defect", "defect"], missed=counts["defect", "non_defect"],
                false_alarms=counts["non_defect", "defect"],
                uncertain=sum(n for (_, label), n in counts.items() if label == "uncertain"),
                p50_ms=statistics.median(times), p95_ms=times[ceil(len(times) * .95) - 1])


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit("Usage: adoption-score.py truth.csv predictions.jsonl [...]")
    with open(sys.argv[1], encoding="utf-8") as source:
        keys = list(csv.DictReader(source))
    truth = {row["id"]: row["truth"] for row in keys}
    if len(keys) != 200 or Counter(truth.values()) != {"defect": 100, "non_defect": 100}:
        raise ValueError("Expected 200 distinct cases, balanced by label")
    for filename in sys.argv[2:]:
        print(json.dumps(score(truth, filename)))
