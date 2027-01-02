# Product Roadmap

An interactive tool for planning epics, features, and milestones, with a focus on seeing work by workstream.

**[Try the demo](https://www.brandonwdavis.com/roadmap/)** (works on phones too, but the dragging functionality needs a mouse)

![Product Roadmap in the workstream view, with epics, features, and milestones grouped into colored lanes](images/product-roadmap.jpg)

## Why I built it

When I found myself without a license for a roadmapping tool, I figured why not build my own. I've used tools like Aha! in the past, and this was a chance to put my own touch on how a roadmap is managed.

The demo shows a sample roadmap for a made-up personal finance app.

## What it does

- **Two views of the same roadmap:** see epics in priority order on a timeline, or grouped into workstream lanes
- **Color by workstream:** every epic, feature, and milestone takes its workstream's color, so it's easy to identify even when collapsed
- **Drag to plan:** move items to change their dates, drag the edges of epics and features to resize them, or drag up and down to reorder them
- **Dates that stay in sync:** moving an epic brings its features and milestones along, and features can't be dragged outside their epic
- **Progress and status:** an epic's progress is the average of its features, and its status updates as they start and finish. "Delayed" is always set by hand.
- **Undo and history:** undo or redo changes, or open the history to see what changed and revert a single change
- **Light and dark mode:** the choice is shared with [my website](https://www.brandonwdavis.com/), and workstreams keep their colors in both
- **Built-in help:** the **?** button explains the colors, statuses, and drag-and-drop
- **Phone layout:** swipe through the timeline, and tap an item to open it
- **Zoom and date ranges:** fit the whole roadmap on screen, or focus on a quarter, a year, or custom dates

## Where your changes are saved

Edits are saved in your own browser and aren't sent to a server. They stay after a refresh, but they won't appear on another device or for anyone else. **Reset demo** brings back the sample roadmap.

## How it's built

The tool uses plain HTML, CSS, and JavaScript, with no frameworks or build step. I used AI tools to generate code and work through bugs: [Kiro](https://kiro.dev) for the original version, and [Claude](https://claude.com/claude-code) for recent updates.

```
├── index.html     # Page layout and dialogs
├── styles.css     # Styles
├── script.js      # Roadmap logic and sample data
└── images/        # Screenshot
```

To run it yourself, download the repository and open `index.html` in a browser.

## License

[MIT](LICENSE): you're free to use, change, and share this code.
