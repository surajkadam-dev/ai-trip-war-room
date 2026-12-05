import {
  AppError,
} from "../utils/app-error.js";

export const validate = (
  schema,
  source = "body"
) => {
  return (req, res, next) => {
    const result = schema.safeParse(
      req[source]
    );

    if (!result.success) {
      const details = result.error.issues.map(
        (issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })
      );

      return next(
        new AppError(
          "Request validation failed",
          400,
          "VALIDATION_ERROR",
          details
        )
      );
    }

    req.validated ??= {};

    req.validated[source] = result.data;

    next();
  };
};