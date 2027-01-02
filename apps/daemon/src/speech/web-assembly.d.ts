declare namespace WebAssembly {
  type Memory = { readonly buffer: ArrayBuffer };

  function instantiate(
    code: Uint8Array,
    imports: Record<string, Record<string, () => number>>,
  ): Promise<{ readonly instance: { readonly exports: object } }>;
}
