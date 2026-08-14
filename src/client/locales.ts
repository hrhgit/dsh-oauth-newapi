export const zh = {
  instances: 'New API 实例', addSite: '添加 New API 站点', addInstance: '添加实例', cancelAdd: '取消',
  instanceId: '实例标识', displayName: '显示名称', issuer: '站点地址', advancedSettings: '高级设置',
  clientId: 'OAuth 客户端 ID', redirectUri: '回调地址', add: '添加', remove: '移除', configured: '预置',
  noInstances: '尚未配置 New API 实例', configuration: 'New API 配置', group: '分组', token: '令牌',
  managedToken: '创建托管令牌', models: '模型', refreshModels: '刷新模型', saveModels: '保存模型',
  searchModels: '搜索模型', selectGroup: '选择分组', selectToken: '选择令牌', loading: '加载中',
  loadFailed: '加载失败', saved: '已保存', stale: '分组或令牌已变化，模型列表可能已过期',
  neverFetched: '完成分组和令牌选择后会自动获取一次', lastFetched: '上次成功获取', selectedCount: '已选',
  protocol: '协议', emptyModels: '没有可用模型', retry: '重试', accountSync: '正在读取账号配置',
  useAccount: '设为当前账号', inactiveAccount: '此站点当前使用另一个账号',
} as const

export const en: Record<keyof typeof zh, string> = {
  instances: 'New API instances', addSite: 'Add New API site', addInstance: 'Add instance', cancelAdd: 'Cancel',
  instanceId: 'Instance ID', displayName: 'Display name', issuer: 'Site URL', advancedSettings: 'Advanced settings',
  clientId: 'OAuth client ID', redirectUri: 'Redirect URI', add: 'Add', remove: 'Remove', configured: 'Configured',
  noInstances: 'No New API instances configured', configuration: 'New API configuration', group: 'Group', token: 'Token',
  managedToken: 'Create managed token', models: 'Models', refreshModels: 'Refresh models', saveModels: 'Save models',
  searchModels: 'Search models', selectGroup: 'Select group', selectToken: 'Select token', loading: 'Loading',
  loadFailed: 'Load failed', saved: 'Saved', stale: 'The group or token changed; the model list may be stale',
  neverFetched: 'Models are fetched once after selecting a group and token', lastFetched: 'Last successful fetch', selectedCount: 'Selected',
  protocol: 'Protocol', emptyModels: 'No models available', retry: 'Retry', accountSync: 'Loading account configuration',
  useAccount: 'Use this account', inactiveAccount: 'Another account is active for this site',
}

export type LocaleKey = keyof typeof zh
