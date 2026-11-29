Mnemo for macOS and Windows, free to download.

**Fixed:** learning the confidence score no longer leaves out the judgements of notes that changed since their message was extracted. In a living memory this dropped most judgements (on a real memory, 139 of 146 notes judged useful), so « Toward real results » hardly moved. The score now learns from all of them; it is better calibrated, and the progress may first go down before it moves with your judgements. `mnemo banc contexte --apprendre` does the same (`--empreintes exclure` for the old behaviour).

**Changed:** the background relearning now also starts an hour after 10 messages judged on the Train page, so the progress follows your judging; gestures alone still relearn at most once a day.
