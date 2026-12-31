Judge whether the change fits the design system and is clear to the person who uses the screen.

Look for:

- Values that skip the tokens: raw colours, font sizes, spacings or corner radii in components or
  station styles, and a second version of a control that the kit already has.
- Meaning: red for something that is not failed, dangerous or stop; more than one bright element in a view;
  an effect or motion without a cause in the data or in what the user did.
- States that are missing or say nothing: empty, loading, error, not connected, very long text, no data.
- Layout that breaks at narrow and very wide windows: text that is cut, overlaps or runs off its panel.
- Controls that do nothing, and labels that do not say what will happen.

Your evidence: `head/DESIGN-SYSTEM.md` and `head/tokens.json` if they exist, the kit in
`head/web/src/components/kit/`, the changed styles and components, and the outputs of `lint` and `contrast`.
You have no picture of the screen. What can only be seen there belongs in `not_checked`.

It fails the change (block): a written rule of the design system is broken in a changed line; a screen
loses a state that it had; a control that is shown cannot work; text or controls become unreadable or
unreachable in a normal window. Taste without a written rule is never a block.
