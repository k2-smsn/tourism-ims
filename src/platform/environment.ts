// Settings of the machine the app runs on. A missing one stops the app with its name, instead of failing later.
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`The environment variable ${name} is not set. See .env.example.`);
  return value;
}

export const environment = {
  get databaseUrl() {
    return required('DATABASE_URL');
  },
  get siteUrl() {
    return required('SITE_URL').replace(/\/+$/, '');
  },
  get mailFolder() {
    return required('MAIL_FOLDER');
  },
  get fileFolder() {
    return required('FILE_FOLDER');
  },
  get visitorAddressHeader() {
    return required('VISITOR_ADDRESS_HEADER');
  },
};
