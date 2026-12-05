import type { Plugin } from "graphql-yoga";
import {
  GraphQLError,
  parse,
  type DocumentNode,
  type SelectionSetNode,
  Kind,
} from "graphql";
import { assertCsrf, PUBLIC_MUTATIONS } from "../auth";
import { GRAPHQL_MAX_DEPTH, isProduction } from "./config";

function maxFieldDepth(node: DocumentNode): number {
  function depthOf(selectionSet: { selections: readonly { kind: string; selectionSet?: { selections: readonly unknown[] } }[] } | undefined, d: number): number {
    if (!selectionSet?.selections?.length) return d;
    let max = d;
    for (const sel of selectionSet.selections) {
      if (sel.kind === Kind.FIELD && sel.selectionSet) {
        max = Math.max(max, depthOf(sel.selectionSet as typeof selectionSet, d + 1));
      }
      if (sel.kind === Kind.INLINE_FRAGMENT || sel.kind === Kind.FRAGMENT_SPREAD) {
        const frag = sel as { selectionSet?: typeof selectionSet };
        if (frag.selectionSet) {
          max = Math.max(max, depthOf(frag.selectionSet, d + 1));
        }
      }
    }
    return max;
  }
  let max = 0;
  for (const def of node.definitions) {
    if (def.kind === Kind.OPERATION_DEFINITION && def.selectionSet) {
      max = Math.max(max, depthOf(def.selectionSet, 1));
    }
  }
  return max;
}

function selectionUsesIntrospection(selectionSet: SelectionSetNode | undefined): boolean {
  if (!selectionSet) return false;
  for (const sel of selectionSet.selections) {
    if (sel.kind === Kind.FIELD) {
      const name = sel.name.value;
      if (name === "__schema" || name === "__type") return true;
      if (selectionUsesIntrospection(sel.selectionSet)) return true;
    }
    if (sel.kind === Kind.INLINE_FRAGMENT && selectionUsesIntrospection(sel.selectionSet)) {
      return true;
    }
  }
  return false;
}

export function queryUsesIntrospection(query: string): boolean {
  const doc = parse(query);
  for (const def of doc.definitions) {
    if (def.kind === Kind.OPERATION_DEFINITION && selectionUsesIntrospection(def.selectionSet)) {
      return true;
    }
    if (def.kind === Kind.FRAGMENT_DEFINITION && selectionUsesIntrospection(def.selectionSet)) {
      return true;
    }
  }
  return false;
}

function mutationFieldNames(doc: DocumentNode, operationName?: string | null): string[] {
  const names: string[] = [];
  for (const def of doc.definitions) {
    if (def.kind !== Kind.OPERATION_DEFINITION || def.operation !== "mutation") continue;
    if (operationName && def.name?.value !== operationName) continue;
    for (const sel of def.selectionSet.selections) {
      if (sel.kind === Kind.FIELD) names.push(sel.name.value);
    }
  }
  return names;
}

export function securityGraphQLPlugins(): Plugin[] {
  const plugins: Plugin[] = [
    {
      onParams({ params: { query } }) {
        if (!query) return;
        if (isProduction() && queryUsesIntrospection(query)) {
          throw new GraphQLError("Introspection is disabled");
        }
        const doc = parse(query);
        if (maxFieldDepth(doc) > GRAPHQL_MAX_DEPTH) {
          throw new GraphQLError("Query exceeds maximum depth");
        }
      },
      onExecute({ args }) {
        const names = mutationFieldNames(args.document, args.operationName);
        if (names.length === 0) return;
        if (names.every((name) => PUBLIC_MUTATIONS.has(name))) return;
        assertCsrf(args.contextValue.request);
      },
    },
  ];
  return plugins;
}