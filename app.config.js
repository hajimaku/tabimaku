// app.json を基本に、Web の配信パス（GitHub Pages では /tabimaku）をビルド時に設定する
module.exports = ({ config }) => {
  const base = process.env.WEB_BASE_URL || '';
  return {
    ...config,
    experiments: { ...(config.experiments || {}), ...(base ? { baseUrl: base } : {}) },
  };
};
