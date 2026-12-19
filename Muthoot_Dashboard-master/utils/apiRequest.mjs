// The app's way to call the API. It returns the same { data, error } shape as useFetch,
// but every call reaches the server. useFetch must not be used here: after one success it
// answers an identical later request from memory without contacting the server.
export async function apiRequest(url, options, fetcher = $fetch) {
  try {
    return { data: { value: await fetcher(url, options) }, error: { value: null } };
  } catch (error) {
    return { data: { value: undefined }, error: { value: error } };
  }
}
