import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath, URL } from "node:url";
import tseslint from "typescript-eslint";

const webDirectory = fileURLToPath(new URL("apps/web/", import.meta.url));

function staticSpecifier(node) {
  if (node?.type === "Literal" && typeof node.value === "string") {
    return node.value;
  }
  if (node?.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0].value.cooked;
  }
}

function crossesWebBoundary(specifier, filename) {
  if (specifier.startsWith("@jargon/")) {
    return specifier !== "@jargon/db";
  }
  if (/^file:/i.test(specifier)) {
    return true;
  }
  if (!specifier.startsWith(".") && !isAbsolute(specifier)) {
    return false;
  }
  const target = relative(webDirectory, resolve(dirname(filename), specifier));
  return target === ".." || target.startsWith(`..${sep}`);
}

const webWorkspaceImports = {
  meta: {
    schema: [],
    messages: {
      outsideWeb: "Use @jargon/db to read from another workspace package.",
    },
  },
  create(context) {
    function check(node) {
      const specifier = staticSpecifier(node);
      if (specifier && crossesWebBoundary(specifier, context.filename)) {
        context.report({ node, messageId: "outsideWeb" });
      }
    }

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.source),
      TSExternalModuleReference: (node) => check(node.expression),
      "CallExpression[callee.name='require']": (node) => check(node.arguments[0]),
    };
  },
};

export default defineConfig(
  globalIgnores(["**/dist/", "**/coverage/"]),
  {
    files: ["**/*.{js,jsx,mjs,cjs}"],
    extends: [js.configs.recommended],
  },
  {
    files: ["**/*.jsx"],
    languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
  },
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    extends: [tseslint.configs.recommended],
  },
  {
    files: ["apps/web/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    plugins: { workspace: { rules: { "web-imports": webWorkspaceImports } } },
    rules: { "workspace/web-imports": "error" },
  },
  {
    files: ["apps/web/src/**/*.{tsx,jsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{ name: "react-dom/client", message: "Render static templates on the server." }],
        patterns: [{
          regex: "^react$",
          importNamePattern: "^use(?!Id$)",
          message: "Put browser behavior in a Stimulus controller. Static templates can use useId.",
        }],
      }],
      "no-restricted-syntax": ["error", {
        selector: "ImportDeclaration[source.value='react'][importKind!='type'] :matches(ImportDefaultSpecifier, ImportNamespaceSpecifier)",
        message: "Use named React imports in static templates.",
      }, {
        selector: "JSXAttribute[name.name=/^(ref$|on)/]",
        message: "Use Stimulus targets and actions in static templates.",
      }],
    },
  },
);
