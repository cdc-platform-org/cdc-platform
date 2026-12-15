/**
 * `partialUpdate(schema)`: the zod 3 meaning of `schema.partial()` for PATCH/PUT bodies.
 *
 * Why: in zod 4 `.partial()` wraps each field in optional() but a field with `.default(x)` still returns x when the key
 * is absent, so a one-field update such as `{ isFeatured: true }` would also write `galleryImages: []`, `order: 0`,
 * `isOnSale: false` ... to the database. For an update, an absent key must stay absent. This strips every `.default()`
 * layer from the fields and then makes them optional. Create schemas keep their defaults. Object-level options
 * (strict/passthrough) are kept because it uses `extend`; it cannot be used on a schema that already has refinements.
 */
import { z } from 'zod';

function stripDefault(field: z.ZodType): z.ZodType {
  let current = field;
  // optional(default(x)) and default(optional(x)) both appear in this code base.
  while (current instanceof z.ZodDefault || current instanceof z.ZodOptional) {
    current = current.unwrap() as z.ZodType;
  }
  return current;
}

export function partialUpdate<T extends z.ZodObject<any>>(schema: T): ReturnType<T['partial']> {
  const shape: Record<string, z.ZodType> = {};
  for (const [key, field] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
    shape[key] = stripDefault(field).optional();
  }
  return schema.extend(shape) as unknown as ReturnType<T['partial']>;
}
