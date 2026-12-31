import { mcp } from "@better-auth/mcp";
import { jwt } from "better-auth/plugins";
import { getTableColumns } from "drizzle-orm";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { session, user } from "@/db/schema/auth";
import * as oauth from "@/db/schema/oauth";

type ProviderModel = {
  fields: Record<string, {
    type: string;
    required?: boolean;
    unique?: boolean;
    defaultValue?: unknown;
    index?: boolean;
    references?: { model: string; field: string; onDelete?: string };
  }>;
  indexes?: { fields: string[]; unique?: boolean }[];
};

const providerSchema: Record<string, ProviderModel> = {
  ...mcp({
    resource: "https://example.com/api/mcp",
    loginPage: "/entrar",
    consentPage: "/admin/integracoes/autorizar",
  }).schema,
  ...jwt().schema,
};
const tables: Record<string, PgTable> = { ...oauth, user, session };
const sqlTypes: Record<string, string> = {
  string: "text", "string[]": "text[]", boolean: "boolean",
  number: "integer", date: "timestamp with time zone", json: "jsonb",
};

function snakeCase(name: string) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

describe("MCP OAuth and JWT schema compatibility", () => {
  for (const [model, definition] of Object.entries(providerSchema)) {
    it(`matches every provider field and constraint in ${model}`, () => {
      const table = tables[model]!;
      const columns = getTableColumns(table);
      const config = getTableConfig(table);
      expect(config.name).toBe(snakeCase(model));
      expect(Object.keys(columns).sort()).toEqual(["id", ...Object.keys(definition.fields)].sort());
      expect(columns.id!.primary).toBe(true);
      expect(columns.id!.getSQLType()).toBe("text");
      expect(columns.id!.hasDefault).toBe(false);

      for (const [name, field] of Object.entries(definition.fields)) {
        const column = columns[name]!;
        expect(column.name, name).toBe(snakeCase(name));
        expect(column.getSQLType(), name).toBe(sqlTypes[field.type]);
        expect(column.notNull, name).toBe(field.required !== false);
        expect(column.isUnique, name).toBe(field.unique === true);
        expect(column.hasDefault, name).toBe(field.defaultValue !== undefined);
        if (field.defaultValue !== undefined && !Array.isArray(field.defaultValue)) {
          expect(column.default, name).toEqual(field.defaultValue);
        }
        if (field.index || field.references) {
          expect(config.indexes.some((entry) => entry.config.columns[0] && "name" in entry.config.columns[0]
            && entry.config.columns[0].name === column.name), name).toBe(true);
        }
        if (field.references) {
          const reference = field.references;
          const foreignKey = config.foreignKeys.find((key) => key.reference().columns[0] === column);
          expect(foreignKey, name).toBeDefined();
          expect(foreignKey!.reference().foreignColumns[0], name)
            .toBe(getTableColumns(tables[reference.model]!)[reference.field]);
          expect(foreignKey!.onDelete, name).toBe(reference.onDelete ?? "cascade");
        }
      }
      for (const index of definition.indexes ?? []) {
        expect(config.indexes.some((entry) =>
          entry.config.unique === (index.unique === true)
          && entry.config.columns.length === index.fields.length
          && entry.config.columns.every((column, position) => "name" in column && column.name === columns[index.fields[position]!]!.name),
        )).toBe(true);
      }
    });
  }
});
