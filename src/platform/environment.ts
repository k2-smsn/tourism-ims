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
  // The way the database knows the app: a password inside the address, or a token of AWS that is valid for minutes.
  get databaseSignIn(): 'password' | 'iam' {
    const way = process.env.DATABASE_SIGN_IN || 'password';
    if (way !== 'password' && way !== 'iam') throw new Error('DATABASE_SIGN_IN is either password or iam.');
    return way;
  },
  get siteUrl() {
    return required('SITE_URL').replace(/\/+$/, '');
  },
  // With a sender, emails are sent by Amazon SES. Without one, they are written to a folder.
  get mailFrom() {
    return process.env.MAIL_FROM || null;
  },
  get mailFolder() {
    return required('MAIL_FOLDER');
  },
  // With a bucket, files are kept in Amazon S3. Without one, they are kept in a folder.
  get fileBucket() {
    return process.env.FILE_BUCKET || null;
  },
  get fileFolder() {
    return required('FILE_FOLDER');
  },
  // On AWS, the name of the secret that CloudFront sends with every request.
  get frontDoorSecretName() {
    return process.env.FRONT_DOOR_SECRET_NAME || null;
  },
  // The key for the seals on sessions and links. On AWS it is a secret with this name, and elsewhere a setting.
  get sealSecretName() {
    return process.env.SEAL_SECRET_NAME || null;
  },
  get sealSecret() {
    return required('SEAL_SECRET');
  },
  // Set on a website for testers, whose example data goes back to its beginning.
  get examplesStartOver() {
    return process.env.EXAMPLES_START_OVER === 'yes';
  },
  get visitorAddressHeader() {
    return required('VISITOR_ADDRESS_HEADER');
  },
};
