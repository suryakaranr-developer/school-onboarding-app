// OpenAPI description of the API: lets a QA agent discover endpoints and propose API tests.
const err = { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
module.exports = {
  openapi: '3.0.3',
  info: { title: 'School Onboarding API', version: '1.0.0', description: 'Admins onboard schools with a student CSV; teachers can view schools.' },
  paths: {
    '/api/auth/login': {
      post: {
        summary: 'Sign in (sets an `sid` cookie and returns a bearer token)',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['username', 'password'], properties: { username: { type: 'string' }, password: { type: 'string' } } } } } },
        responses: { 200: { description: 'Signed in' }, 401: err },
      },
    },
    '/api/auth/me': { get: { summary: 'Current user', security: [{ bearer: [] }], responses: { 200: { description: 'User' }, 401: err } } },
    '/api/schools': {
      get: { summary: 'List schools with student counts (any signed-in user)', security: [{ bearer: [] }], responses: { 200: { description: 'Schools' }, 401: err } },
      post: {
        summary: 'Onboard a school with a student CSV (administrators only)',
        security: [{ bearer: [] }],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['schoolName', 'city', 'studentsCsv'],
                properties: { schoolName: { type: 'string' }, city: { type: 'string' }, studentsCsv: { type: 'string', format: 'binary', description: 'CSV with columns studentId,name,grade; max 1 MB' } },
              },
            },
          },
        },
        responses: {
          201: { description: 'Created. Duplicate student IDs inside the CSV are reported in `duplicates` and must not be imported twice.' },
          400: err, 401: err, 403: err, 409: { description: 'School name already exists (case-insensitive)' }, 413: err, 415: err, 422: { description: 'CSV is missing required columns' },
        },
      },
    },
    '/api/schools/{id}': { get: { summary: 'School and its students', security: [{ bearer: [] }], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'School' }, 404: err } } },
    '/api/logs': { get: { summary: 'Recent structured server logs (admin). Correlate with the X-Request-Id response header.', security: [{ bearer: [] }], responses: { 200: { description: 'Logs' }, 403: err } } },
    '/api/test-support/reset': { post: { summary: 'Delete all schools and students (admin; for test setup)', security: [{ bearer: [] }], responses: { 200: { description: 'OK' } } } },
  },
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } },
    schemas: { Error: { type: 'object', properties: { error: { type: 'string' }, errors: { type: 'object', additionalProperties: { type: 'string' } } } } },
  },
};
