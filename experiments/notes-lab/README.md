# Tala Notes Lab

Compare note enhancement prompts with blind votes. The current round compares the winning complete-document prompt with a refinement on seven fictional meetings. Both can rewrite shorthand, regroup related material, add topic sections, and use supporting sub-bullets. The refinement targets exact source details, commitment attribution, final decisions, and direct prose.

Previous rounds are archived in `.local/round-1.json` through `.local/round-3.json`, with votes retained in `.local/votes.json`. Their feedback favored topic organization and fuller useful detail. The complete-document candidates use an experimental schema inside the lab. Quotes are checked for exact matches, while claim accuracy and coverage require review.

Granola’s published workflow informed the experiment. Typed notes guide what gets expanded, and added points can be traced to the transcript. Both candidates use Tala's local model runtime. Both document candidates render newly generated Markdown. [Granola’s AI-enhanced notes guide](https://docs.granola.ai/help-center/taking-notes/ai-enhanced-notes)

## Generate a round

Generate a round and start the local voting app from the repository root.

```sh
make notes-lab-generate
make notes-lab
```

Open [Tala Notes Lab](http://127.0.0.1:4317/). The generator uses the local Qwen3.5 4B Q4 model downloaded by Tala and the llama runtime built by `scripts/cleanup-runtime.sh`. You can override either path with `TALA_TEST_SUMMARY_MODEL` and `TALA_TEST_SUMMARY_RUNTIME`. The generator uses Tala’s regular transcript formatting, rendering, and quote checks. The initial round took about seven minutes on this Mac. Failed generations appear in the ballot as errors.

## Vote

- Compare A and B against the original notes. Expand **What to check** to verify the kinds of details that matter in each case.
- Pick A, B, an equal result, or neither. Add an optional comment before voting. For a saved vote, edit the comment and use **Save comment** or navigate to another comparison.
- **Next unvoted** jumps past comparisons you’ve already rated. Reloading resumes at the first unvoted comparison.
- After every comparison has a vote, open **Results** to see the tallies, generation errors, and prompt texts. The prompts remain hidden during voting, and A/B placement varies between comparisons.

Votes are saved in `.local/votes.json` by round. Use one server instance per vote file. The app binds to loopback, and inference runs offline.

## Iterate

Update [prompts.json](prompts.json) or add fictional meetings to [fixtures.json](fixtures.json), regenerate, and restart the web UI. The `baseline` identifier always loads Tala’s built-in enhancement prompt. The default run file is `.local/run.json`. Set `TALA_NOTES_LAB_RESULT` to an absolute path under `.local` in both commands to keep a dated round alongside the default one. Votes for earlier rounds stay in the vote file. If the initial background server is still running, find its PID in `.local/server.pid`.

Use comments and error counts to decide what to change. A candidate that wins on these fixtures can be tried as an override under **Settings → Meeting notes → Prompts → Notebook with written notes**. Include a fresh fixture in the next round to check whether the changes generalize.

To reuse a saved control, set `TALA_NOTES_LAB_PREVIOUS` to an absolute archived run path when generating. Outputs are reused only when the model filename, prompt instructions and mode, original notes, and transcript match. Use this with the same installed model file.
