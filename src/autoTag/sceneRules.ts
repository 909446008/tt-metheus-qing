export const STREAM_SCENE_SUBJECT_RULE = '画面以正文为准，不为凑数编造人物、动作或剧情。';

export const SCENE_PRIORITY = '优先表现女性的外貌魅力、造型、姿态、神情及人物互动，主体与视角服从剧情，无女性时正常选图。恋爱、亲密及成人互动可密集配图，动作发起、姿势与相对位置变化、神情反应及互动结果可分别成页，勿因一页多格而合并关键瞬间。普通对话、独白、环境和物品可跳过，关键转折除外。不平均分配，不重复画面。';

export function selectionNote(rules?: string): string {
  return rules?.trim() ? '【用户配图位置要求】\n' + rules.trim() : '';
}
