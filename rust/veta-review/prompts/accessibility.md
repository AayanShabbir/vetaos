Judge whether everybody can still use what the change touches: with a keyboard, a screen reader, large text,
less motion or weak eyesight. The measure is WCAG 2.2, level AA.

Look for:

- Things to click that are not a button or a link, or that cannot be reached or used with the keyboard. Focus
  that is lost, trapped, invisible or in an order that makes no sense, above all when something opens or closes.
- Missing names: controls with only an icon, fields without a label, pictures without a text, a name that does
  not hold the visible label.
- Roles and states that are wrong or never change: expanded, selected, checked, current, disabled.
- News that only the eye gets: errors, loading, results, live values. Also the opposite, a live region that
  never stops talking.
- Meaning by colour alone, contrast below 4.5:1 for text or 3:1 for controls and focus.
- Motion that ignores `prefers-reduced-motion`, time limits, targets smaller than 24 by 24 pixels, and content that
  is lost at 200% zoom.

Your evidence: the changed components and styles, the kit in `head/web/src/components/kit/`, the tests, and the output of
`contrast`. It covers only the pairs it lists. Calculate other pairs from the real token values, or put them in
`not_checked`. What needs a real browser or screen reader also belongs there.

It fails the change (block): somebody can no longer do a task that the screen offers, cannot tell what a control
is or what state it has, or cannot read a text that matters; or something accessible became less so. Name the person
and the step at which they are stuck. If the change has no interface, say so in
`checked` next to the changed files, and pass.
