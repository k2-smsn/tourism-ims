// Reads a secret of AWS by its name, such as `/islaya/front-door`.
export async function readSecret(name: string): Promise<string> {
  if (!name) throw new Error('The name of a secret is missing.');
  const { SSMClient, GetParameterCommand } = await import('@aws-sdk/client-ssm');
  const { Parameter } = await new SSMClient({}).send(new GetParameterCommand({ Name: name, WithDecryption: true }));
  if (!Parameter?.Value) throw new Error(`The secret ${name} is empty.`);
  return Parameter.Value;
}
