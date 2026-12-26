import unittest
import zlib

from puffer import HEADER, Score, evaluate, lines, parse


def row(t, event="timer", buffer=1.2, cum=0, index=0, session="s"):
    return f"{t * 1_000_000},{session},{index},0,x,{event},{buffer},{cum}"


def analyze(*rows):
    return evaluate(*parse([",".join(HEADER), *rows]))


class PlaybackTests(unittest.TestCase):
    def test_counter_and_events_are_hidden_from_rank(self):
        score = []
        for tail in [[], [row(50, "rebuffer"), row(80, "play", cum=.03)]]:
            report = analyze(row(0, "startup"), row(20), *tail, row(100, buffer=.08))
            score.append(report["queue_audit"][0]["low_samples"])
            self.assertEqual(report["target_streams"]["any_rebuffer"], int(bool(tail)))
        self.assertEqual(score, [1, 1])

    def test_startup_cannot_trigger(self):
        report = analyze(row(10, "init", 0), row(20, buffer=.01), row(25, "startup", 0, .9),
                         row(90, buffer=.101), row(120))
        self.assertFalse(report["queue_audit"])
        self.assertEqual(report["target_streams"]["completed_450ms"], 0)

    def test_budget_ranks_and_breaks_ties_by_order(self):
        rows = []
        for i, low in enumerate((.2, .1, .08)):
            rows.extend([row(0, "startup", index=i), row(10, buffer=low, index=i), row(500, index=i)])
        r = analyze(*rows)
        self.assertEqual(r["eligible"], 3)
        self.assertEqual(r["review_budget"], 1)
        self.assertEqual(r["queue_audit"][0]["stream_ordinal"], 2)
        self.assertEqual(r["unbudgeted_low_buffer"]["reviewed"], 2)

    def test_duration_and_receipt_boundaries(self):
        for elapsed in (449, 450):
            r = analyze(row(0, "startup"), row(10, buffer=.1), row(510, "rebuffer", cum=.25),
                        row(1000, "play", cum=.25 + elapsed / 1000), row(1100))
            self.assertEqual(r["target_streams"]["completed_450ms"], int(elapsed >= 450))
            self.assertEqual(r["first_low_within_500ms_of_first_rebuffer"], 1)

    def test_unfinished_pair_is_counted_only_for_primary(self):
        r = analyze(row(0, "startup"), row(100), row(110, "rebuffer"), row(140, buffer=.1))
        self.assertEqual(r["target_streams"], {"any_rebuffer": 1, "completed_450ms": 0})
        self.assertEqual(r["eligible_events"]["unpaired_or_invalid"], 1)

    def test_exclusions_and_stream_identity(self):
        r = analyze(row(0, "startup"), row(1), row(2), row(3, index=1),
                    row(0, "startup", session="x"), row(1, session="x"),
                    row(0, "startup", session="y"), row(0, "startup", session="y"),
                    row(10, "startup", index=2), row(8, index=2), row(9, index=2))
        self.assertEqual(r["eligible"], 1)
        self.assertEqual(r["excluded"], {"insufficient_timers": 1, "missing_or_multiple_startup": 2,
                                          "clock_regression": 1})

    def test_truncated_tail_not_counted(self):
        obj = zlib.compressobj(wbits=31)
        raw = obj.compress(b"first\nsecond\npart") + obj.flush()
        self.assertEqual(list(lines(raw[:-5])), ["first", "second"])

    def test_bad_csv_rejected(self):
        for rows in (["wrong header"], [",".join(HEADER), row(0, buffer="NaN")],
                     [",".join(HEADER), row(0, event="something_else")]):
            with self.assertRaises(ValueError):
                parse(rows)


if __name__ == "__main__":
    unittest.main()
