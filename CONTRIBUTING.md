# 参与贡献

欢迎提交 Issue 和 Pull Request。

## 本地开发

```bash
npm install
npm start
npm run check
npm test
```

## 提交前检查

- 运行 `npm run check` 与 `npm test`，确保所有测试通过。
- 新增核心逻辑时，请同步在 `tests/` 下补充单元测试。
- 界面改动请保持标准桌面应用的简洁风格，避免内置任何预设宠物图片。
- 提交信息尽量使用清晰的动词开头，例如 `fix: ...`、`feat: ...`、`docs: ...`。

## 反馈问题

提交 Issue 时请附上系统版本、Node/Electron 版本、复现步骤与预期效果。
