"""
Pure Python Random Forest regressor (standard library only).

Rows are plain lists. The first `n_categorical` columns are categorical
(split on "== value"); the remaining columns are numeric (split on "<= value").
Shared by the demand, price and recommendation models.
"""

import math
import random


def _best_split(rows, targets, indices, feature_indices, min_leaf, n_categorical):
    """Split with the largest variance reduction (needs only counts and sums)."""
    n = len(indices)
    total_sum = 0.0
    for i in indices:
        total_sum += targets[i]

    best = None
    best_score = total_sum * total_sum / n  # score of "no split"

    for feature in feature_indices:
        stats = {}
        for i in indices:
            value = rows[i][feature]
            entry = stats.get(value)
            if entry is None:
                stats[value] = [1, targets[i]]
            else:
                entry[0] += 1
                entry[1] += targets[i]

        if len(stats) < 2:
            continue

        if feature < n_categorical:
            for value, (count, value_sum) in stats.items():
                right_count = n - count
                if count < min_leaf or right_count < min_leaf:
                    continue
                right_sum = total_sum - value_sum
                score = (value_sum * value_sum / count
                         + right_sum * right_sum / right_count)
                if score > best_score + 1e-12:
                    best_score = score
                    best = (feature, "cat", value)
        else:
            left_count = 0
            left_sum = 0.0
            for value in sorted(stats):
                count, value_sum = stats[value]
                left_count += count
                left_sum += value_sum
                right_count = n - left_count
                if right_count == 0:
                    break
                if left_count < min_leaf or right_count < min_leaf:
                    continue
                right_sum = total_sum - left_sum
                score = (left_sum * left_sum / left_count
                         + right_sum * right_sum / right_count)
                if score > best_score + 1e-12:
                    best_score = score
                    best = (feature, "num", value)

    return best


def _build_tree(rows, targets, indices, depth, rng, n_categorical,
                max_depth, min_leaf, max_features):
    mean = sum(targets[i] for i in indices) / len(indices)

    if depth >= max_depth or len(indices) < 2 * min_leaf:
        return {"v": mean}

    n_features = len(rows[0])
    k = n_features if max_features is None else min(max_features, n_features)
    feature_indices = rng.sample(range(n_features), k)
    split = _best_split(rows, targets, indices, feature_indices,
                        min_leaf, n_categorical)
    if split is None:
        return {"v": mean}

    feature, kind, threshold = split
    if kind == "cat":
        left = [i for i in indices if rows[i][feature] == threshold]
        right = [i for i in indices if rows[i][feature] != threshold]
    else:
        left = [i for i in indices if rows[i][feature] <= threshold]
        right = [i for i in indices if rows[i][feature] > threshold]

    if not left or not right:
        return {"v": mean}

    return {
        "f": feature,
        "k": kind,
        "t": threshold,
        "l": _build_tree(rows, targets, left, depth + 1, rng, n_categorical,
                         max_depth, min_leaf, max_features),
        "r": _build_tree(rows, targets, right, depth + 1, rng, n_categorical,
                         max_depth, min_leaf, max_features),
    }


def _predict_tree(node, row):
    while "v" not in node:
        value = row[node["f"]]
        if node["k"] == "cat":
            node = node["l"] if value == node["t"] else node["r"]
        else:
            node = node["l"] if value <= node["t"] else node["r"]
    return node["v"]


def train_forest(rows, targets, n_categorical, n_trees=40, max_depth=8,
                 min_leaf=3, max_features=None, max_samples=4000, seed=42):
    """Train a bagged forest: each tree sees a bootstrap sample of the rows."""
    rng = random.Random(seed)
    n = len(rows)
    sample_size = min(n, max_samples)
    trees = []
    for _ in range(n_trees):
        indices = [rng.randrange(n) for _ in range(sample_size)]
        trees.append(_build_tree(rows, targets, indices, 0, rng, n_categorical,
                                 max_depth, min_leaf, max_features))
    return trees


def predict_forest(trees, row):
    if not trees:
        return 0.0
    return sum(_predict_tree(tree, row) for tree in trees) / len(trees)


def holdout_metrics(rows, targets, n_categorical, params, test_fraction=0.2):
    """Train on 80% of the rows; return MAE, RMSE and R2 on the other 20%."""
    rng = random.Random(params.get("seed", 42))
    order = list(range(len(rows)))
    rng.shuffle(order)
    test_size = max(1, int(len(order) * test_fraction))
    test_idx = order[:test_size]
    train_idx = order[test_size:]

    trees = train_forest([rows[i] for i in train_idx],
                         [targets[i] for i in train_idx],
                         n_categorical, **params)

    errors = []
    actual = []
    for i in test_idx:
        prediction = max(0.0, predict_forest(trees, rows[i]))
        errors.append(prediction - targets[i])
        actual.append(targets[i])

    mae = sum(abs(e) for e in errors) / len(errors)
    rmse = math.sqrt(sum(e * e for e in errors) / len(errors))
    mean_actual = sum(actual) / len(actual)
    ss_tot = sum((a - mean_actual) ** 2 for a in actual)
    ss_res = sum(e * e for e in errors)
    r2 = (1 - ss_res / ss_tot) if len(actual) > 1 and ss_tot > 0 else None
    return mae, rmse, r2
