# Run progress timeline

The selected design is 03: show milestones interleaved with tool actions in the existing run disclosure. Keep its theme selectors, row markup, counts, failure indicators, and preferences. Web and Electron share the surface; native mobile continues to hide tool activity.

A milestone is explicit public narration: one short, standalone bold label immediately before a tool call. It becomes a timeline entry, not a chat message or a reasoning excerpt. Longer narration keeps its existing behavior. The separate Thinking and Reasoning panels render Markdown in text already visible there. Links and image descriptions are text only. This does not change reasoning visibility or turn it into a milestone. Native mobile has no corresponding reasoning panel. A dedicated field on each tool step keeps milestones in order across live and saved views.

A separate progress card would duplicate the activity layout. Parsing provider reasoning would tie the feature to provider formatting and could display text that was not written as an update.

For commands on a paired computer, the timeline shows the selected device’s registered name when it’s available, for example `Shell cmd on Workstation A`. Older steps and calls without a name keep `User computer shell`.
