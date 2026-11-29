import inquirer from 'inquirer';

class Prompt {
  constructor({ container }) {
    this.createPrompt =
      container.createPrompt ||
      (async (type, options) => {
        const answers = await (container.inquirer || inquirer).prompt([{ type, name: 'answer', ...options }]);
        return answers.answer;
      });
    this.prompts = {};
  }

  register(pluginPrompts, namespace = 'default') {
    this.prompts[namespace] = this.prompts[namespace] || {};
    Object.assign(this.prompts[namespace], pluginPrompts);
  }

  async show({ enabled = true, prompt: promptName, namespace = 'default', task, context }) {
    if (!enabled) return false;

    const prompt = this.prompts[namespace][promptName];
    const { type, ...definition } = prompt;
    const options = {
      ...definition,
      message: prompt.message(context),
      ...('choices' in prompt ? { choices: prompt.choices(context) } : {}),
      ...('transformer' in prompt ? { transformer: prompt.transformer(context) } : {})
    };

    const answer = await this.createPrompt(type, options);

    const doExecute = type === 'confirm' ? answer : true;

    return doExecute && task ? await task(answer) : false;
  }
}

export default Prompt;
