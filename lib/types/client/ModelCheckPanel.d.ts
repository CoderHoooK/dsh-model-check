/**
 * The floating model-check panel: a small fixed window over the app frame.
 * Expanded it lists every registered provider's models with checkboxes and a
 * "test all" / "test selected" action pair; minimized it collapses to a badge
 * showing the last summary. Only the panel's own box captures pointer events,
 * so the rest of the page keeps working while a check runs in the host.
 * @module dsh-model-check/client/ModelCheckPanel
 */
/** The floating panel entry. */
export declare function ModelCheckPanel(): import("react").JSX.Element;
