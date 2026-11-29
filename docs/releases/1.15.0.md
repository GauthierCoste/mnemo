Mnemo for macOS and Windows, free to download.

**New: two verdicts for the confidence score.** A learned score is no longer just accepted or refused:
- **« The percentages are right »** (new state « Calibrated »): with enough judgements, a score whose percentages match what is really useful shows them in the ranking, up to the ceiling your judgements check (« > 20 % » above it, « more than 20 % » in plain words). It orders the ranking and chooses the leads, but Mnemo does not inject on its own yet.
- **« Mnemo injects on its own »** (« Accepted »), which needs the first. The proof now depends on the errors: with no wrong note above the threshold, 9 are enough; with one wrong, 15; two, 21; three, 25 (at the default required precision of 80 %), instead of a fixed 25.

**Train page:** a new line « Injection on its own » says what automatic injection waits for: accurate percentages, the notes still to prove (« 9 right with no error, or 15 with 1… ») and about how many more messages to judge, or, when the score rarely goes above the threshold, that it waits for a finer score rather than more judgments. « Toward real results » now follows the volumes of the first verdict: judgments, useful ones, sessions and « Nothing useful here ».

**Changed:** your gestures (➤, ✗, notes read) still teach the score its order, but no longer raise its overall level: that is learned again on your validated judgements alone. Relearning in the background never loses a calibrated level either.

**Upgrading:** a score learned before this version keeps its state (accepted stays accepted; refused stays refused until the next training, which gives it its two verdicts).
