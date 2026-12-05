export const isValidCoordinates = (coordinates) => {
  if (
    !Array.isArray(coordinates) ||
    coordinates.length !== 2
  ) {
    return false;
  }

  const [longitude, latitude] = coordinates;

  return (
    Number.isFinite(longitude) &&
    Number.isFinite(latitude) &&
    longitude >= -180 &&
    longitude <= 180 &&
    latitude >= -90 &&
    latitude <= 90
  );
};

export const createGeoPoint = (
  latitude,
  longitude
) => {
  const coordinates = [longitude, latitude];

  if (!isValidCoordinates(coordinates)) {
    throw new RangeError(
      "Invalid geographic coordinates"
    );
  }

  return {
    type: "Point",
    coordinates,
  };
};

export const kilometersToMeters = (kilometers) => {
  return kilometers * 1000;
};