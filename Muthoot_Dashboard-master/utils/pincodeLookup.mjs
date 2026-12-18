// Interprets the reply of the public postal pincode service.
//
//   found    - the service knows the pincode: district and state are filled in.
//   notFound - the service answered but has no record of it. This does NOT mean
//              the pincode is invalid (the service's data has gaps), so the
//              caller keeps the pincode and lets the user type district/state.
//   failed   - no usable reply (network error, blocked, timeout, bad body).
export const PINCODE_LOOKUP_URL = "https://api.postalpincode.in/pincode/";

export function parsePincodeResponse(body) {
  const result = Array.isArray(body) ? body[0] : null;
  if (!result || typeof result !== "object") {
    return { status: "failed" };
  }
  const office = Array.isArray(result.PostOffice) ? result.PostOffice[0] : null;
  if (result.Status === "Success" && office?.District && office?.State) {
    return { status: "found", district: office.District, state: office.State };
  }
  return { status: "notFound" };
}

export async function lookupPincode(pincode, fetcher) {
  try {
    return parsePincodeResponse(await fetcher(`${PINCODE_LOOKUP_URL}${pincode}`));
  } catch {
    return { status: "failed" };
  }
}
