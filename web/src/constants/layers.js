// Keep these values in sync with the --layer-* variables in src/index.css.
// Every modal, drawer and floating overlay must use one of these categories;
// do not add arbitrary z-index values at call sites.
export const LAYER_Z_INDEX = Object.freeze({
  layout: 100,
  drawer: 200,
  modal: 300,
  nestedModal: 400,
  confirmation: 500,
  overlay: 600,
  notification: 700,
});

export const DEFAULT_LAYER = "modal";

export const getLayerZIndex = (layer = DEFAULT_LAYER) =>
  LAYER_Z_INDEX[layer] ?? LAYER_Z_INDEX[DEFAULT_LAYER];
