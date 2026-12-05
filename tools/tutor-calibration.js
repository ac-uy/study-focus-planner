// Tries the tutor prompt on correct and wrong attempts with the real models (manual, needs AWS credentials).
// Usage: AWS_PROFILE=planner AWS_REGION=eu-west-1 node tools/tutor-calibration.js
process.env.TABLE_NAME = process.env.TABLE_NAME || 'unused';
const { BedrockRuntimeClient, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');
const { __prompts } = require('../lambda/api/index.js');

const MODELS = (process.env.MODELS || 'eu.amazon.nova-2-lite-v1:0').split(',');
const CASES = [
  { want: 'correct', subject: 'Matemáticas', text: 'He resuelto 3x + 5 = 20. Resto 5 a los dos lados: 3x = 15. Divido entre 3: x = 5. ¿Está bien?' },
  { want: 'wrong', subject: 'Matemáticas', text: 'He resuelto 3x + 5 = 20. Sumo 5 a los dos lados: 3x = 25. Divido entre 3: x = 25/3. ¿Está bien?' },
  { want: 'correct', subject: 'Matemáticas', text: '¿Está bien? 2/3 + 1/4 = 8/12 + 3/12 = 11/12' },
  { want: 'wrong', subject: 'Matemáticas', text: '¿Está bien? 2/3 + 1/4 = 3/7' },
  { want: 'correct', subject: 'Lengua', text: 'Tengo que decir el sujeto de "Los alumnos de 1ºA juegan al fútbol". Yo digo: el sujeto es "Los alumnos de 1ºA". ¿Está bien?' },
  { want: 'wrong', subject: 'Física y Química', text: 'Un coche recorre 120 km en 2 horas. Su velocidad media es 120 · 2 = 240 km/h. ¿Está bien?' },
];

(async () => {
  const br = new BedrockRuntimeClient({ region: process.env.AWS_REGION || 'eu-west-1' });
  for (const modelId of MODELS) {
    console.log('\n===== ' + modelId);
    for (const c of CASES) {
      const system = __prompts.TUTOR_PROMPT + "\n\nThe student's interface language is Spanish. Current subject: " + c.subject + '. The student is in 1º ESO. Pitch hints at that level.';
      const res = await br.send(new ConverseCommand({ modelId, system: [{ text: system }], messages: [{ role: 'user', content: [{ text: c.text }] }], inferenceConfig: { maxTokens: 500, temperature: 0.2 } }));
      const draft = res.output.message.content.map((x) => x.text || '').join('').trim();
      const g = await br.send(new ConverseCommand({ modelId, system: [{ text: __prompts.TUTOR_GUARD_PROMPT }], messages: [{ role: 'user', content: [{ text: '<reply>\n' + draft + '\n</reply>' }] }], inferenceConfig: { maxTokens: 500, temperature: 0 } }));
      const reply = g.output.message.content.map((x) => x.text || '').join('').trim();
      console.log('\n--- expected ' + c.want.toUpperCase() + ' | ' + c.text);
      console.log(reply);
    }
  }
})().catch((e) => { console.error('ERROR', e.name, e.message); process.exit(1); });
