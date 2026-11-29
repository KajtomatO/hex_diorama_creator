"""Property/fuzz test: random mutation sequences never break domain invariants."""

import random

from hexdio.model import GridSize, Project


def test_random_mutations_preserve_invariants():
    rng = random.Random(1234)
    cols, rows = 6, 4
    p = Project(GridSize(cols, rows))

    for _ in range(2000):
        cell = (rng.randrange(cols), rng.randrange(rows))
        if rng.random() < 0.5:
            p.adjust_level(cell, rng.randint(-5, 5))
        else:
            p.set_level(cell, rng.randint(-3, 9))

        # invariants that must always hold
        assert p.levels.shape == (cols, rows)
        assert p.levels.min() >= 0
