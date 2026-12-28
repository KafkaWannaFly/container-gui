/** @type {import('stylelint').Config} */
export default {
  extends: ["stylelint-config-standard"],
  rules: {
    "import-notation": "string",
    "selector-class-pattern": [
      "^(ant-.+|d-[ACD]|[a-z][a-z0-9]*(-[a-z0-9]+)*)$",
      { message: "Expected class selector to be kebab-case" },
    ],
    // Would require reordering rules, which changes the cascade.
    "no-descending-specificity": null,
    // `word-break: break-word` has no replacement that lays out identically.
    "declaration-property-value-keyword-no-deprecated": null,
  },
};
