# V2.0 更新到 `SHUXUAN_ZHANG_AI` 分支

前提：仓库根目录应直接看到 `backend/`、`docs/` 等目录，不应再额外套一层重复的 `WorkShop-AI/` 文件夹。

## 目标目录

```text
repo-root/
├─ backend/
│  └─ database/
│     └─ proposals/
│        └─ 008_provider_profile_extensions_PROPOSAL.sql
└─ docs/
   └─ member3-provider/
      ├─ README_CN.md
      ├─ CHANGELOG_V2.md
      ├─ GIT_UPDATE_GUIDE_CN.md
      ├─ member3_provider_final.md
      ├─ provider_persona.json
      ├─ provider_journey.json
      ├─ provider_data_model.json
      ├─ provider_erd_current.mmd
      ├─ provider_erd_target.mmd
      ├─ provider_gap_matrix.csv
      ├─ turkey_reference_data.json
      └─ turkey_market_sources.md
```

## GitHub 网页操作

1. 切换到 branch：`SHUXUAN_ZHANG_AI`。
2. 打开 `docs/member3-provider/`。
3. `Add file` → `Upload files`。
4. 上传 V2 包中除 SQL 外的所有文档/JSON/CSV/MMD 文件。
   - 同名文件会作为本次分支的新版本提交。
   - 新文件 `CHANGELOG_V2.md`、`GIT_UPDATE_GUIDE_CN.md`、`turkey_reference_data.json`、`turkey_market_sources.md` 会新增。
5. Commit message 建议：

```text
refactor(provider): localise provider model for Turkey v2
```

6. 打开 `backend/database/proposals/`。
7. 上传并覆盖 `008_provider_profile_extensions_PROPOSAL.sql`。
8. 第二个 commit 可写：

```text
chore(db): update Turkey provider schema proposal
```

9. 不要把 proposal 移到 `backend/database/migrations/`。
10. Push/commit 完成后把 branch 名 `SHUXUAN_ZHANG_AI` 发给 Backend/Database 负责人，让他 pull/fetch 后 review。

## 如果本地用 Git

```bash
git switch SHUXUAN_ZHANG_AI
git pull

# 覆盖 docs 文件，并覆盖 proposal SQL 后：
git status
git diff -- docs/member3-provider backend/database/proposals/008_provider_profile_extensions_PROPOSAL.sql

git add docs/member3-provider
git add backend/database/proposals/008_provider_profile_extensions_PROPOSAL.sql

git commit -m "refactor(provider): localise provider model for Turkey v2"
git push origin SHUXUAN_ZHANG_AI
```

## 给 Backend/Database 负责人 review 时说明

```text
Provider V2.0 has been updated on SHUXUAN_ZHANG_AI.
The current ERD file is unchanged and still represents the implemented Database V1.
The target ERD/JSON/SQL proposal now adds Turkey-specific provider commercial status,
private business identity, NVI-aligned address components, verified-phone state,
credentials and portfolio. The SQL is proposal-only; please review before converting
it into a formal migration and synchronising API/validation/tests.
```
