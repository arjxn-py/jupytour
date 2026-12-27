import type { JupyterFrontEndPlugin } from '@jupyterlab/application';

import SKILL from '../.agents/skills/jupytour/SKILL.md';

export const skill: JupyterFrontEndPlugin<void> = {
  id: 'jupytour:skill',
  description: 'Teaches the AI in the Jupyter chat to make tours',
  autoStart: true,
  activate: async app => {
    // The chat is optional, and without it this package does not exist.
    const chat = await import('@jupyter-ai/agent-lite').catch(() => undefined);
    const skills = chat && (await app.resolveOptionalService(chat.ISkillRegistry));
    const [, name, description, instructions] = SKILL.match(/^---\nname: (.+)\ndescription: '(.+)'\n---\n([^]+)$/)!;
    skills?.registerSkill({ name, description, instructions, resources: [] });
  }
};
