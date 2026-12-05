import {
  AppError,
} from "../utils/app-error.js";

export const notFound = (req, res, next) => {
  next(
    new AppError(
      "Route not found",
      404,
      "ROUTE_NOT_FOUND"
    )
  );
};

export const errorHandler = (
  error,
  req,
  res,
  next
) => {
  if (res.headersSent) {
    return next(error);
  }

  let statusCode = 500;
  let code = "INTERNAL_ERROR";
  let message = "Internal server error";
  let details;

  if (error instanceof AppError) {
    statusCode = error.statusCode;
    code = error.code;
    message = error.message;
    details = error.details;
  } else if (error.name === "ValidationError") {
    statusCode = 400;
    code = "DATABASE_VALIDATION_ERROR";
    message = "Invalid database input";
  } else if (error.name === "CastError") {
    statusCode = 400;
    code = "INVALID_IDENTIFIER";
    message = "Invalid resource identifier";
  } else if (error.code === 11000) {
    statusCode = 409;
    code = "DUPLICATE_RESOURCE";
    message = "Resource already exists";
  } else if (error.type === "entity.parse.failed") {
    statusCode = 400;
    code = "INVALID_JSON";
    message = "Invalid JSON request body";
  } else if (error.type === "entity.too.large") {
    statusCode = 413;
    code = "PAYLOAD_TOO_LARGE";
    message = "Request body is too large";
  }

  if (statusCode >= 500) {
    req.log?.error(
      {
        errorName: error.name,
        errorCode: error.code,
        requestId: req.id,
      },
      "Unhandled request error"
    );
  }

  return res.status(statusCode).json({
    success: false,
    message,
    code,

    requestId: req.id,

    ...(details ? { details } : {}),
  });
};