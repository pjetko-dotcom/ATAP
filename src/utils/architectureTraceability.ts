export interface TraceComponent {
  id: string;
  name: string;
}

export function getTraceComponents(architecture: unknown): TraceComponent[] {
  if (architecture == null) return [];
  if (typeof architecture !== "object" || Array.isArray(architecture)) {
    throw new Error("Invalid architecture model");
  }
  const { components } = architecture as { components?: unknown };
  if (components === undefined) return [];
  if (!Array.isArray(components)) throw new Error("Invalid architecture components");

  return components.map((component: unknown) => {
    if (!component || typeof component !== "object" || Array.isArray(component)) {
      throw new Error("Invalid architecture component");
    }
    const { id, name } = component as { id?: unknown; name?: unknown };
    if (typeof id !== "string" || typeof name !== "string") {
      throw new Error("Invalid architecture component ID or name");
    }
    return { id, name };
  });
}
