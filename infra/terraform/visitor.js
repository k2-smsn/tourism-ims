// Runs for every request before it goes to the app. Both headers are written here, so a visitor cannot make them up.
function handler(event) {
  var request = event.request;
  request.headers['x-forwarded-host'] = { value: request.headers.host.value };
  request.headers['x-visitor-address'] = { value: event.viewer.ip };
  return request;
}
