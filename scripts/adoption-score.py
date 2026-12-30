"""Score completed local predictions separately from inference."""
import argparse
import csv
import json
import re
import statistics
from collections import Counter, defaultdict
from math import ceil


def read_pairs(index, truth):
    with open(index, encoding="utf-8") as source:
        entries = re.findall(r'<article><h2>([a-f0-9-]+)</h2><p>Scope: [^<]+</p>'
                             r'<a href="png/([a-f0-9-]+)-before\.png"', source.read())
    if Counter(case for case, _ in entries) != Counter(truth.keys()):
        raise ValueError("Expected every case exactly once in the review pack")
    pairs = defaultdict(list)
    for case, image in entries:
        pairs[image].append(case)
    if any(sorted(truth[c] for c in pair) != ["defect", "non_defect"] for pair in pairs.values()):
        raise ValueError("Expected one defect and one allowed change per image pair")
    return list(pairs.values())


def score(truth, path, pairs=None):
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
    result = dict(model=model, correct=correct, accuracy_pct=100 * correct / len(rows),
                  detected=counts["defect", "defect"], missed=counts["defect", "non_defect"],
                  false_alarms=counts["non_defect", "defect"],
                  uncertain=sum(n for (_, label), n in counts.items() if label == "uncertain"),
                  p50_ms=statistics.median(times), p95_ms=times[ceil(len(times) * .95) - 1])
    if pairs is not None:
        right = {r["id"] for r in rows if r["prediction"] == truth[r["id"]]}
        result["both_correct"] = sum(a in right and b in right for a, b in pairs)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("truth")
    parser.add_argument("predictions", nargs="+")
    parser.add_argument("--index", help="Review pack index.html for paired scoring")
    args = parser.parse_args()
    with open(args.truth, encoding="utf-8") as source:
        keys = list(csv.DictReader(source))
    truth = {row["id"]: row["truth"] for row in keys}
    if len(keys) != 200 or Counter(truth.values()) != {"defect": 100, "non_defect": 100}:
        raise ValueError("Expected 200 distinct cases, balanced by label")
    pairs = read_pairs(args.index, truth) if args.index else None
    for filename in args.predictions:
        print(json.dumps(score(truth, filename, pairs)))
