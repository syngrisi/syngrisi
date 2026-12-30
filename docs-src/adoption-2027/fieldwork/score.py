#!/usr/bin/env python3
"""Score a blinded AI review CSV using only the Python standard library."""

import csv
import math
import sys
from pathlib import Path

FIELDS = {"id", "truth", "prediction", "manual_seconds", "assisted_seconds", "critical_miss"}
LABELS = {"defect", "non_defect", "uncertain"}


def score(rows, gate=False):
    if not rows:
        raise ValueError("CSV has no examples")
    if gate and len(rows) != 200:
        raise ValueError(f"gate requires exactly 200 examples; got {len(rows)} (diagnostic only)")
    counts = {(truth, pred): 0 for truth in LABELS for pred in LABELS}
    manual, assisted, paired_reductions, critical, seen = [], [], [], 0, set()
    for row in rows:
        example_id = (row["id"] or "").strip()
        if not example_id or example_id in seen:
            raise ValueError(f"missing or duplicate id: {example_id!r}")
        seen.add(example_id)
        truth, pred = row["truth"], row["prediction"]
        if truth not in LABELS or pred not in LABELS:
            raise ValueError(f"invalid label for {row['id']}")
        control = float(row["manual_seconds"])
        aided = float(row["assisted_seconds"])
        if not math.isfinite(control) or not math.isfinite(aided) or control <= 0 or aided < 0:
            raise ValueError(f"times must be finite; manual_seconds > 0 and assisted_seconds >= 0 for {example_id}")
        if row["critical_miss"] not in {"0", "1"}:
            raise ValueError(f"critical_miss must be 0 or 1 for {row['id']}")
        counts[(truth, pred)] += 1
        manual.append(control)
        assisted.append(aided)
        paired_reductions.append(1 - aided / control)
        critical += int(row["critical_miss"])
    defects = sum(counts[("defect", p)] for p in LABELS)
    negatives = sum(counts[("non_defect", p)] for p in LABELS)
    if gate and (defects != 100 or negatives != 100):
        raise ValueError("gate requires 100 defects and 100 intentional or harmless changes")
    recall = (counts[("defect", "defect")] / defects) if defects else math.nan
    fpr = (counts[("non_defect", "defect")] / negatives) if negatives else math.nan
    def median(values):
        values = sorted(values)
        return (values[(len(values) - 1) // 2] + values[len(values) // 2]) / 2

    paired_reduction = median(paired_reductions)
    return counts, recall, fpr, median(manual), median(assisted), paired_reduction, critical


def read_csv(path):
    with Path(path).open(newline="", encoding="utf-8") as stream:
        reader = csv.DictReader(stream)
        if not reader.fieldnames or not FIELDS.issubset(reader.fieldnames):
            raise ValueError("required columns: " + ",".join(sorted(FIELDS)))
        return list(reader)


def report(rows, gate=False):
    counts, recall, fpr, manual_median, assisted_median, reduction, critical = score(rows, gate)
    print("truth\\prediction | defect | non_defect | uncertain")
    for truth in ("defect", "non_defect", "uncertain"):
        print(f"{truth:16} | " + " | ".join(str(counts[(truth, p)]) for p in ("defect", "non_defect", "uncertain")))
    print(f"examples={len(rows)} defect_recall={recall:.3f} false_positive_rate={fpr:.3f}")
    print(f"manual_median_seconds={manual_median:.1f} assisted_median_seconds={assisted_median:.1f}")
    print(f"median_paired_reduction={reduction:.1%} critical_misses={critical}")
    success = assisted_median <= manual_median * 0.70 and critical == 0
    result = ("PASS" if success else "FAIL") if gate else "NOT_EVALUATED"
    print(f"median_time_reduction={1 - assisted_median/manual_median:.1%} gate_result={result}")
    return not gate or success


def self_test():
    positives = [
        {"id": "p1", "truth": "defect", "prediction": "defect", "manual_seconds": "20", "assisted_seconds": "10", "critical_miss": "0"},
        {"id": "p2", "truth": "defect", "prediction": "uncertain", "manual_seconds": "20", "assisted_seconds": "20", "critical_miss": "1"},
    ]
    negatives = [
        {"id": "n1", "truth": "non_defect", "prediction": "non_defect", "manual_seconds": "20", "assisted_seconds": "10", "critical_miss": "0"},
        {"id": "n2", "truth": "non_defect", "prediction": "defect", "manual_seconds": "20", "assisted_seconds": "30", "critical_miss": "0"},
    ]
    sample = positives + negatives
    counts, recall, fpr, manual_median, assisted_median, reduction, critical = score(sample)
    assert counts[("defect", "defect")] == 1 and counts[("defect", "uncertain")] == 1
    assert counts[("non_defect", "non_defect")] == 1 and counts[("non_defect", "defect")] == 1
    assert recall == 0.5 and fpr == 0.5 and manual_median == 20 and assisted_median == 15 and reduction == 0.25 and critical == 1
    try:
        score(sample, gate=True)
        raise AssertionError("small gate sample was accepted")
    except ValueError as error:
        assert "exactly 200" in str(error)
    for bad in ([sample[0], sample[0]], [{**sample[0], "manual_seconds": "NaN"}], [{**sample[0], "assisted_seconds": "inf"}], [{**sample[0], "manual_seconds": "0"}]):
        try:
            score(bad)
            raise AssertionError("invalid sample was accepted")
        except ValueError:
            pass
    full = [dict(sample[i % len(sample)], id=f"x{i}") for i in range(200)]
    score(full, gate=True)
    print("self-test passed (positive/negative, paired reduction, diagnostic/gate size, duplicate and invalid times)")


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--self-test"]:
            self_test()
        elif len(sys.argv) in (2, 3) and (len(sys.argv) == 2 or sys.argv[2] == "--gate"):
            if not report(read_csv(sys.argv[1]), gate=len(sys.argv) == 3):
                sys.exit(1)
        else:
            raise ValueError("usage: score.py file.csv [--gate] | --self-test")
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"error: {error}", file=sys.stderr)
        sys.exit(2)
