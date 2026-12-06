declare module 'swagger2openapi' {
  interface ConvertOptions {
    patch?: boolean;
    warnOnly?: boolean;
  }
  interface ConvertResult {
    openapi: unknown;
  }
  const converter: {
    convertObj(swagger: object, options: ConvertOptions): Promise<ConvertResult>;
  };
  export = converter;
}
