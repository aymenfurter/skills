# Hill Climb for draw.io

1. Identify the `.drawio` file and target pages. Keep the original intact.
   Work on a copy in a dedicated scratch Git repository with only the working
   diagram in it. Use this repository as `workspace_path`, not the user's
   checkout. Keep a separate source and PNG pair outside it for every
   candidate and round. Git checkpoints skip files over 512 KiB. For large
   diagrams, omit `workspace_path` and restore from the saved pairs instead.
2. For an existing diagram, render the original before editing. Change the
   editable shapes, labels, geometry and connectors, not the PNG. For compressed
   diagrams, use draw.io to export uncompressed XML before editing. Preserve
   the meaning, arrow directions, links, layers and unrelated pages.
3. Export each version to a **new** absolute path. For example, with the
   draw.io Desktop CLI:

   ```sh
   drawio --export --format png --page-index 1 --width 1600 --output "$png" "$source"
   ```

   Use the same page, width and background for each comparison. Inspect the
   export. If it exceeds 2 MiB, reduce the width and check legibility again.
   For multiple pages, give judges all page exports and use a labeled contact
   sheet in page order for the ladder. If rendering fails or a judge cannot
   inspect images, report the blocker. Do not score XML or reuse an old PNG.
4. Have each judge open the images. Check reading order, label fit, contrast,
   connector crossings and arrow endpoints against the intended relationships.
   For best-of-N, give every judge all candidate images. For later rounds,
   show the previous and current images together. Record the reviewed PNG as
   `{"kind":"image","path":"/absolute/round-1.png"}`.
5. Before `record_round` with `from_candidate`, put the winner's **source**
   in the working repository. On retry, verify the working source against the
   saved `retry_from_round` copy and restore that copy if necessary. Compare
   against its render, not the rejected one.
6. At completion, check that the user's original has not changed independently.
   Apply the best source to the requested destination, export it again and
   verify the delivered PNG matches the winning diagram. Report the source
   and PNG paths. Do not leave a rejected revision in the destination.
