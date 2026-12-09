"""Small rigid-box equilibrium and transaction regression cases."""
import unittest
from dataclasses import replace

from stability import StabilityState


class StaticStabilityTests(unittest.TestCase):
    def test_offset_stack_rejects_unbalanced_resultant(self):
        state = StabilityState(1000)
        for i in range(6):
            contacts = [] if not i else [(str(i - 1), 20 * i, 0, 20 * (i - 1) + 100, 100)]
            accepted = state.try_box(str(i), 20*i, 0, 100*i, 100, 100, 100, contacts,
                                     weight=1, commit=True)
            self.assertEqual(accepted, i < 5)
        self.assertTrue(state.verify())

    def test_bridge_and_alternate_capacity_distribution(self):
        state = StabilityState(1000)
        self.assertTrue(state.try_box("a", 0, 0, 0, 50, 100, 50, [], 1, 4, commit=True))
        self.assertTrue(state.try_box("b", 50, 0, 0, 50, 100, 50, [], 1, 6, commit=True))
        contacts = [("a", 0, 0, 50, 100), ("b", 50, 0, 100, 100)]
        self.assertTrue(state.try_box("bridge", 0, 0, 50, 100, 100, 50, contacts, 10))
        self.assertTrue(state.try_box("bridge", 0, 0, 50, 100, 100, 50, contacts, 10, commit=True))
        self.assertTrue(state.verify())
        self.assertFalse(state.try_box("extra", 0, 0, 100, 100, 100, 50,
                                       [("bridge", 0, 0, 100, 100)], .1, commit=True))
        self.assertTrue(state.verify())

    def test_bridge_with_empty_middle(self):
        state = StabilityState(1000)
        for label, x in (("left", 0), ("right", 80)):
            self.assertTrue(state.try_box(label, x, 0, 0, 20, 100, 50, [], 1, commit=True))
        self.assertTrue(state.try_box("bridge", 0, 0, 50, 100, 100, 50,
                                      [("left", 0, 0, 20, 100), ("right", 80, 0, 100, 100)],
                                      3, commit=True))
        self.assertTrue(state.verify())

    def test_trial_is_pure_and_clone_independent(self):
        state = StabilityState(1)
        self.assertTrue(state.try_box("base", 0, 0, 0, 1, 1, 1, [], 1, 160, True))
        clone = state.clone()
        args = ("upper", 0, 0, 1, 1, 1, 1, [("base", 0, 0, 1, 1)])
        self.assertTrue(state.try_box(*args))
        self.assertFalse(state.try_box(*args, weight=161, commit=True))
        self.assertTrue(clone.try_box(*args, commit=True))
        self.assertTrue(state.try_box(*args, commit=True))
        self.assertFalse(state.try_box(*args))
        self.assertTrue(state.verify())

    def test_verify_rebuilds_contacts_and_ignores_cached_reactions(self):
        state = StabilityState(1000)
        state.try_box("a", 0, 0, 0, 10, 10, 10, [], 1, 10, True)
        state.try_box("b", 0, 0, 10, 10, 10, 10, [("a", 0, 0, 10, 10)], 2, commit=True)
        state._carried.clear()
        state._outgoing.clear()
        self.assertTrue(state.verify())
        state._boxes["a"] = replace(state._boxes["a"], max_load=1)
        self.assertFalse(state.verify())

    def test_rejects_imaginary_contacts_and_invalid_mass(self):
        state = StabilityState(1000)
        self.assertFalse(state.try_box("a", 0, 0, 10, 10, 10, 10, [], 1))
        self.assertFalse(state.try_box("a", 0, 0, 0, 10, 10, 10, [], float("nan")))
        self.assertTrue(state.try_box("a", 0, 0, 0, 10, 10, 10, [], 1, commit=True))
        self.assertFalse(state.try_box("b", 9, 0, 10, 10, 10, 10,
                                       [("a", 9, 0, 19, 10)], 1))


if __name__ == "__main__":
    unittest.main()
