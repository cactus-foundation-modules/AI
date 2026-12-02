// The panel's own styling, injected by the panel itself.
//
// It renders inside the shop's product editor, which has a stylesheet of its
// own - but that stylesheet belongs to the shop, and this module does not
// depend on the shop. So it brings its own, written entirely in core's semantic
// tokens so it follows the site's theme in light and dark without knowing
// anything about either.
export const panelCss = `
.aiph-card{background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius-lg);padding:1.25rem}
.aiph-head{margin:0 0 0.25rem;font-size:0.9375rem;font-weight:600}
.aiph-blurb{margin:0 0 1rem;font-size:0.8125rem;color:var(--color-text-secondary);max-width:60ch}
.aiph-group{margin-bottom:1rem}
.aiph-group-head{margin:0 0 0.125rem;font-size:0.8125rem;font-weight:600}
.aiph-group-blurb{margin:0 0 0.5rem;font-size:0.75rem;color:var(--color-text-secondary)}
.aiph-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(7rem,100%),1fr));gap:0.5rem}
.aiph-tile{position:relative;display:block;border:1px solid var(--color-border);border-radius:var(--radius-md);overflow:hidden;background:var(--color-bg-subtle);cursor:pointer;padding:0;text-align:left;width:100%}
.aiph-tile[data-picked="true"]{outline:2px solid var(--color-primary);outline-offset:1px;border-color:var(--color-primary)}
.aiph-tile[data-busy="true"]{opacity:0.55}
.aiph-tile img{width:100%;aspect-ratio:1;object-fit:cover;display:block}
.aiph-tile-label{display:block;padding:0.25rem 0.375rem;font-size:0.6875rem;color:var(--color-text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;border-top:1px solid var(--color-border);background:var(--color-surface)}
.aiph-tick{position:absolute;top:0.375rem;left:0.375rem;width:1.125rem;height:1.125rem;border-radius:var(--radius-full);border:1px solid var(--color-border);background:var(--color-surface);display:flex;align-items:center;justify-content:center;font-size:0.6875rem;line-height:1;color:var(--color-on-primary)}
.aiph-tile[data-picked="true"] .aiph-tick{background:var(--color-primary);border-color:var(--color-primary)}
.aiph-row{display:flex;flex-wrap:wrap;gap:1rem;align-items:flex-end;margin-bottom:1rem}
.aiph-field{display:flex;flex-direction:column;gap:0.25rem;min-width:0}
.aiph-label{font-size:0.8125rem;font-weight:500}
.aiph-hint{margin:0.25rem 0 0;font-size:0.75rem;color:var(--color-text-secondary);max-width:60ch}
.aiph-actions{display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center}
.aiph-note{font-size:0.75rem;color:var(--color-text-secondary)}
.aiph-details{margin:0 0 1rem;font-size:0.8125rem}
.aiph-details summary{cursor:pointer;color:var(--color-text-secondary)}
/* A textarea carries its own intrinsic width from its cols attribute, and only
   the prompt box escapes it by sitting in a stretching flex column. The house
   style box is not in one, so it was a paragraph of prose being typed into
   something the width of a postcode. Every textarea in the panel is told
   outright instead of relying on where it happens to sit. */
.aiph-card textarea{display:block;width:100%;box-sizing:border-box;resize:vertical}
.aiph-details textarea{margin-top:0.5rem}
.aiph-fold{border:1px solid var(--color-border);border-radius:var(--radius-md);padding:0.5rem 0.75rem;background:var(--color-bg-subtle)}
/* A flex summary takes the browser's own disclosure triangle away with it,
   so the panel draws its own rather than leaving a fold with nothing to say it
   is one. Built from borders in currentColor, which is a token here. */
.aiph-fold>summary{cursor:pointer;display:flex;gap:0.5rem;align-items:baseline;flex-wrap:wrap;list-style:none}
.aiph-fold>summary::-webkit-details-marker{display:none}
.aiph-fold>summary::before{content:'';flex:0 0 auto;align-self:center;width:0;height:0;
  border-left:5px solid currentColor;border-top:4px solid transparent;border-bottom:4px solid transparent;
  color:var(--color-text-secondary);transition:transform .15s ease}
.aiph-fold[open]>summary::before{transform:rotate(90deg)}
@media (prefers-reduced-motion:reduce){.aiph-fold>summary::before{transition:none}}
.aiph-fold-title{font-size:0.8125rem;font-weight:600;color:var(--color-text)}
.aiph-fold-count{font-size:0.75rem;color:var(--color-text-secondary)}
.aiph-fold[open]>summary{margin-bottom:0.5rem}
.aiph-tile-wrap{position:relative}
.aiph-remove{position:absolute;top:0.375rem;right:0.375rem;z-index:1;width:1.25rem;height:1.25rem;border-radius:var(--radius-full);border:1px solid var(--color-border);background:var(--color-surface);color:var(--color-text-secondary);font-size:0.75rem;line-height:1;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}
.aiph-remove:hover{color:var(--color-danger);border-color:var(--color-danger)}
.aiph-source{margin:0 0 1rem;border:1px solid var(--color-border);border-radius:var(--radius-md);padding:0.75rem;background:var(--color-bg-subtle)}
.aiph-placeholder{display:flex;align-items:center;justify-content:center;aspect-ratio:1;font-size:0.75rem;color:var(--color-text-secondary);background:var(--color-bg-subtle);border:1px dashed var(--color-border);border-radius:var(--radius-md)}
`
