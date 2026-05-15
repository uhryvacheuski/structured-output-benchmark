/** Renders a JSON Schema as a human-friendly field tree. */

interface FieldProps {
  name: string;
  schema: Record<string, unknown>;
  required: boolean;
  depth?: number;
}

export function SchemaViewer({ schema }: { schema: Record<string, unknown> }) {
  const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
  const requiredFields = (schema.required ?? []) as string[];

  return (
    <div className="font-mono text-sm space-y-0.5">
      {Object.entries(properties).map(([name, fieldSchema]) => (
        <Field
          key={name}
          name={name}
          schema={fieldSchema}
          required={requiredFields.includes(name)}
          depth={0}
        />
      ))}
    </div>
  );
}

function Field({ name, schema, required, depth = 0 }: FieldProps) {
  const type = resolveType(schema);
  const description = schema.description as string | undefined;
  const isObject = schema.type === "object" && !!schema.properties;
  const isArray = schema.type === "array";
  const itemSchema = (schema.items ?? {}) as Record<string, unknown>;
  const isArrayOfObjects = isArray && itemSchema.type === "object" && !!itemSchema.properties;

  return (
    <div style={{ paddingLeft: depth * 16 }}>
      <div className="flex items-baseline gap-2 py-0.5">
        <span className="text-blue-700 font-semibold">{name}</span>
        {required
          ? <span className="text-red-500 text-xs">required</span>
          : <span className="text-gray-400 text-xs">optional</span>}
        <span className="text-purple-600">{type}</span>
        {description && (
          <span className="text-gray-500 text-xs normal-case font-sans">{description}</span>
        )}
        {Array.isArray(schema.enum) && (
          <span className="text-amber-600 text-xs">
            [{(schema.enum as string[]).join(" | ")}]
          </span>
        )}
      </div>

      {/* Nested object fields */}
      {isObject && (
        <div className="border-l-2 border-gray-200 ml-2 pl-1 mt-0.5 mb-1">
          {Object.entries(schema.properties as Record<string, Record<string, unknown>>).map(([k, v]) => (
            <Field key={k} name={k} schema={v as Record<string, unknown>} required={((schema.required ?? []) as string[]).includes(k)} depth={0} />
          ))}
        </div>
      )}

      {isArrayOfObjects && (
        <div className="border-l-2 border-dashed border-gray-200 ml-2 pl-1 mt-0.5 mb-1">
          <div className="text-gray-400 text-xs mb-0.5">items:</div>
          {Object.entries(itemSchema.properties as Record<string, Record<string, unknown>>).map(([k, v]) => (
            <Field key={k} name={k} schema={v as Record<string, unknown>} required={((itemSchema.required ?? []) as string[]).includes(k)} depth={0} />
          ))}
        </div>
      )}
    </div>
  );
}

function resolveType(schema: Record<string, unknown>): string {
  if (schema.type === "array") {
    const items = schema.items as Record<string, unknown> | undefined;
    const itemType = items?.type as string | undefined;
    return itemType ? `${itemType}[]` : "array";
  }
  if (schema.type) return schema.type as string;
  if (schema.anyOf || schema.oneOf) return "union";
  return "any";
}
