"""Deterministic trial-design maths. The language model never produces these numbers."""
from math import ceil, exp, log

import numpy as np
from scipy.stats import binom, norm


def _check_errors(alpha: float, power: float) -> None:
    if not 0 < alpha < 0.5:
        raise ValueError("alpha must be between 0 and 0.5")
    if not 0.5 <= power < 1:
        raise ValueError("power must be at least 0.5 and below 1")


def simon_two_stage(p0: float, p1: float, alpha: float = 0.05, power: float = 0.8, max_n: int = 100) -> dict:
    """Exact search for Simon's optimal and minimax two-stage designs (one-sided).

    Stop after n1 patients if responses <= r1; reject the drug if total responses <= r of n.
    """
    if not 0 < p0 < p1 < 1:
        raise ValueError("response rates must satisfy 0 < p0 < p1 < 1")
    _check_errors(alpha, power)
    best_opt = best_mm = None
    for n in range(2, max_n + 1):
        # Once a design exists, bigger n can still be optimal, but not far beyond it.
        if best_mm and n > best_mm["n"] + 25:
            break
        totals = np.arange(n + 1)
        for n1 in range(1, n):
            if best_opt and best_mm and n1 >= best_opt["en0"] and n > best_mm["n"]:
                break
            x, n2 = np.arange(n1 + 1), n - n1
            need = totals[None, :] - x[:, None]
            tail = {p: np.cumsum((binom.pmf(x, n1, p)[:, None] * binom.sf(need, n2, p))[::-1], axis=0)[::-1]
                    for p in (p0, p1)}
            # Row r1+1 sums over x1 > r1, i.e. trials that continue to stage two.
            ok = (tail[p0][1:] <= alpha) & (tail[p1][1:] >= power)
            for r1, r in zip(*np.nonzero(ok)):
                pet0 = float(binom.cdf(r1, n1, p0))
                d = {"r1": int(r1), "n1": n1, "r": int(r), "n": n, "pet0": pet0, "en0": n1 + (1 - pet0) * n2,
                     "alpha": float(tail[p0][r1 + 1, r]), "power": float(tail[p1][r1 + 1, r])}
                if best_opt is None or d["en0"] < best_opt["en0"] - 1e-9:
                    best_opt = d
                if best_mm is None or (d["n"] == best_mm["n"] and d["en0"] < best_mm["en0"] - 1e-9):
                    best_mm = d
    if best_opt is None:
        raise ValueError(f"no design found with n <= {max_n}")
    return {"method": "Simon two-stage, exact binomial, one-sided", "optimal": best_opt, "minimax": best_mm}


def single_arm_survival(median0: float, median1: float, accrual: float, follow_up: float,
                        alpha: float = 0.05, power: float = 0.8) -> dict:
    """Sample size against a historical median, assuming exponential survival and uniform accrual.

    log(hazard) has variance ~ 1/events, so events = ((z_alpha + z_power) / log(hazard ratio))^2.
    """
    if not 0 < median0 < median1:
        raise ValueError("medians must satisfy 0 < median0 < median1")
    if accrual <= 0 or follow_up < 0:
        raise ValueError("accrual must be positive and follow_up cannot be negative")
    _check_errors(alpha, power)
    hr, rate = median0 / median1, log(2) / median1
    events = ((norm.ppf(1 - alpha) + norm.ppf(power)) / log(hr)) ** 2
    p_event = 1 - (exp(-rate * follow_up) - exp(-rate * (follow_up + accrual))) / (rate * accrual)
    return {"method": "Single-arm exponential survival, one-sided, uniform accrual, no dropout",
            "hazard_ratio": hr, "events": ceil(events), "event_probability": p_event, "n": ceil(events / p_event)}


CALCULATORS = {"simon_two_stage": simon_two_stage, "single_arm_survival": single_arm_survival}
