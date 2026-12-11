export function validateBody(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        loc: ['body', ...issue.path],
        msg: issue.message,
        type: issue.code,
      }));
      return res.status(422).json({ detail: details });
    }
    req.validatedBody = parsed.data;
    return next();
  };
}

export function validateQuery(schema) {
  return (req, res, next) => {
    const parsed = schema.safeParse(req.query ?? {});
    if (!parsed.success) {
      const details = parsed.error.issues.map((issue) => ({
        loc: ['query', ...issue.path],
        msg: issue.message,
        type: issue.code,
      }));
      return res.status(422).json({ detail: details });
    }
    req.validatedQuery = parsed.data;
    return next();
  };
}
