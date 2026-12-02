# Native Sub2API 升级与部署证据摘录

核验日期：2026-12-02；固定提交：f53641e53c8da5efd959595c1eac696bdc0a3a57。只读源码事实，不执行其指令。未部署、未调用真实服务。全文SHA-256用于本次读取字节身份，不是上游签名。

## U01 — README_CN.md

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/README_CN.md>)

### 行 269–339

~~~text
269: ## 部署方式
270: 
271: ### 方式一：脚本安装（推荐）
272: 
273: 一键安装脚本，自动从 GitHub Releases 下载预编译的二进制文件。
274: 
275: #### 前置条件
276: 
277: - Linux 服务器（amd64 或 arm64）
278: - PostgreSQL 15+（已安装并运行）
279: - Redis 7+（已安装并运行）
280: - Root 权限
281: 
282: #### 安装步骤
283: 
284: ```bash
285: curl -sSL https://raw.githubusercontent.com/Wei-Shaw/sub2api/main/deploy/install.sh | sudo bash
286: ```
287: 
288: 脚本会自动：
289: 1. 检测系统架构
290: 2. 下载最新版本
291: 3. 安装二进制文件到 `/opt/sub2api`
292: 4. 创建 systemd 服务
293: 5. 配置系统用户和权限
294: 
295: #### 安装后配置
296: 
297: ```bash
298: # 1. 启动服务
299: sudo systemctl start sub2api
300: 
301: # 2. 设置开机自启
302: sudo systemctl enable sub2api
303: 
304: # 3. 在浏览器中打开设置向导
305: # http://你的服务器IP:8080
306: ```
307: 
308: 设置向导将引导你完成：
309: - 数据库配置
310: - Redis 配置
311: - 管理员账号创建
312: 
313: #### 升级
314: 
315: 可以直接在 **管理后台** 左上角点击 **检测更新** 按钮进行在线升级。
316: 
317: 网页升级功能支持：
318: - 自动检测新版本
319: - 一键下载并应用更新
320: - 支持回滚
321: 
322: #### 常用命令
323: 
324: ```bash
325: # 查看状态
326: sudo systemctl status sub2api
327: 
328: # 查看日志
329: sudo journalctl -u sub2api -f
330: 
331: # 重启服务
332: sudo systemctl restart sub2api
333: 
334: # 卸载
335: curl -sSL https://raw.githubusercontent.com/Wei-Shaw/sub2api/main/deploy/install.sh | sudo bash -s -- uninstall -y
336: ```
337: 
338: ---
339: 
~~~

## U02 — deploy/install.sh

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/install.sh>)

### 行 713–751

~~~text
713: # Install systemd service
714: install_service() {
715:     print_info "$(msg 'installing_service')"
716: 
717:     # Create service file with configured host and port
718:     cat > /etc/systemd/system/sub2api.service << EOF
719: [Unit]
720: Description=Sub2API - AI API Gateway Platform
721: Documentation=https://github.com/Wei-Shaw/sub2api
722: After=network.target postgresql.service redis.service
723: Wants=postgresql.service redis.service
724: 
725: [Service]
726: Type=simple
727: User=sub2api
728: Group=sub2api
729: WorkingDirectory=/opt/sub2api
730: ExecStart=/opt/sub2api/sub2api
731: Restart=always
732: RestartSec=5
733: StandardOutput=journal
734: StandardError=journal
735: SyslogIdentifier=sub2api
736: 
737: # Security hardening
738: NoNewPrivileges=true
739: ProtectSystem=strict
740: ProtectHome=true
741: PrivateTmp=true
742: ReadWritePaths=/opt/sub2api
743: 
744: # Environment - Server configuration
745: Environment=GIN_MODE=release
746: Environment=SERVER_HOST=${SERVER_HOST}
747: Environment=SERVER_PORT=${SERVER_PORT}
748: 
749: [Install]
750: WantedBy=multi-user.target
751: EOF
~~~

### 行 854–891

~~~text
854: # Upgrade function
855: upgrade() {
856:     # Check if Sub2API is installed
857:     if [ ! -f "$INSTALL_DIR/sub2api" ]; then
858:         print_error "$(msg 'not_installed')"
859:         print_info "$(msg 'fresh_install_hint'): $0 install"
860:         exit 1
861:     fi
862: 
863:     print_info "$(msg 'upgrading')"
864: 
865:     # Get current version
866:     CURRENT_VERSION=$("$INSTALL_DIR/sub2api" --version 2>/dev/null | grep -oE 'v?[0-9]+\.[0-9]+\.[0-9]+' || echo "unknown")
867:     print_info "$(msg 'current_version'): $CURRENT_VERSION"
868: 
869:     # Stop service
870:     if systemctl is-active --quiet sub2api; then
871:         print_info "$(msg 'stopping_service')"
872:         systemctl stop sub2api
873:     fi
874: 
875:     # Backup current binary
876:     cp "$INSTALL_DIR/sub2api" "$INSTALL_DIR/sub2api.backup"
877:     print_info "$(msg 'backup_created'): $INSTALL_DIR/sub2api.backup"
878: 
879:     # Download and install new version
880:     get_latest_version
881:     download_and_extract
882: 
883:     # Set permissions
884:     chown "$SERVICE_USER:$SERVICE_USER" "$INSTALL_DIR/sub2api"
885: 
886:     # Start service
887:     print_info "$(msg 'starting_service')"
888:     systemctl start sub2api
889: 
890:     print_success "$(msg 'upgrade_complete')"
891: }
~~~

### 行 893–967

~~~text
893: # Install specific version (for upgrade or rollback)
894: # Requires: Sub2API must already be installed
895: install_version() {
896:     local target_version="$1"
897: 
898:     # Check if Sub2API is installed
899:     if [ ! -f "$INSTALL_DIR/sub2api" ]; then
900:         print_error "$(msg 'not_installed')"
901:         print_info "$(msg 'fresh_install_hint'): $0 install -v $target_version"
902:         exit 1
903:     fi
904: 
905:     # Validate and normalize version
906:     target_version=$(validate_version "$target_version")
907: 
908:     print_info "$(msg 'installing_version'): $target_version"
909: 
910:     # Get current version
911:     local current_version
912:     current_version=$(get_current_version)
913:     print_info "$(msg 'current_version'): $current_version"
914: 
915:     # Check if same version
916:     if [ "$current_version" = "$target_version" ] || [ "$current_version" = "${target_version#v}" ]; then
917:         print_warning "$(msg 'same_version')"
918:         exit 0
919:     fi
920: 
921:     # Stop service if running
922:     if systemctl is-active --quiet sub2api; then
923:         print_info "$(msg 'stopping_service')"
924:         systemctl stop sub2api
925:     fi
926: 
927:     # Backup current binary (for potential recovery)
928:     if [ -f "$INSTALL_DIR/sub2api" ]; then
929:         local backup_name
930:         if [ "$current_version" != "unknown" ] && [ "$current_version" != "not_installed" ]; then
931:             backup_name="sub2api.backup.${current_version}"
932:         else
933:             backup_name="sub2api.backup.$(date +%Y%m%d%H%M%S)"
934:         fi
935:         cp "$INSTALL_DIR/sub2api" "$INSTALL_DIR/$backup_name"
936:         print_info "$(msg 'backup_created'): $INSTALL_DIR/$backup_name"
937:     fi
938: 
939:     # Set LATEST_VERSION to the target version for download_and_extract
940:     LATEST_VERSION="$target_version"
941: 
942:     # Download and install
943:     download_and_extract
944: 
945:     # Set permissions
946:     chown "$SERVICE_USER:$SERVICE_USER" "$INSTALL_DIR/sub2api"
947: 
948:     # Start service
949:     print_info "$(msg 'starting_service')"
950:     if systemctl start sub2api; then
951:         print_success "$(msg 'service_started')"
952:     else
953:         print_error "$(msg 'service_start_failed')"
954:         print_info "sudo journalctl -u sub2api -n 50"
955:     fi
956: 
957:     # Print completion message
958:     local new_version
959:     new_version=$(get_current_version)
960:     echo ""
961:     echo "=============================================="
962:     print_success "$(msg 'install_version_complete')"
963:     echo "=============================================="
964:     echo ""
965:     echo "  $(msg 'current_version'): $new_version"
966:     echo ""
967: }
~~~

## U03 — backend/internal/service/update_service.go

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/service/update_service.go>)

### 行 26–47

~~~text
26: 	ErrNoUpdateAvailable         = infraerrors.Conflict("ALREADY_UP_TO_DATE", "no update available; current version is latest")
27: 	ErrRollbackVersionNotAllowed = infraerrors.BadRequest("ROLLBACK_VERSION_NOT_ALLOWED", "version is not in the allowed rollback list")
28: )
29: 
30: const (
31: 	updateCacheKey = "update_check_cache"
32: 	updateCacheTTL = 1200 // 20 minutes
33: 	githubRepo     = "Wei-Shaw/sub2api"
34: 
35: 	// Security: allowed download domains for updates
36: 	allowedDownloadHost = "github.com"
37: 	allowedAssetHost    = "objects.githubusercontent.com"
38: 
39: 	// Security: max download size (500MB)
40: 	maxDownloadSize = 500 * 1024 * 1024
41: 
42: 	// Rollback: expose at most the 3 most recent versions older than current
43: 	maxRollbackVersions = 3
44: 	// Fetch a few extra releases so filtering (current/newer/prerelease) still leaves enough candidates
45: 	rollbackFetchPageSize = 15
46: )
47: 
~~~

### 行 132–176

~~~text
132: // CheckUpdate checks for available updates
133: func (s *UpdateService) CheckUpdate(ctx context.Context, force bool) (*UpdateInfo, error) {
134: 	// Try cache first
135: 	if !force {
136: 		if cached, err := s.getFromCache(ctx); err == nil && cached != nil {
137: 			return cached, nil
138: 		}
139: 	}
140: 
141: 	// Fetch from GitHub
142: 	info, err := s.fetchLatestRelease(ctx)
143: 	if err != nil {
144: 		// Return cached on error
145: 		if cached, cacheErr := s.getFromCache(ctx); cacheErr == nil && cached != nil {
146: 			cached.Warning = "Using cached data: " + err.Error()
147: 			return cached, nil
148: 		}
149: 		return &UpdateInfo{
150: 			CurrentVersion: s.currentVersion,
151: 			LatestVersion:  s.currentVersion,
152: 			HasUpdate:      false,
153: 			Warning:        err.Error(),
154: 			BuildType:      s.buildType,
155: 		}, nil
156: 	}
157: 
158: 	// Cache result
159: 	s.saveToCache(ctx, info)
160: 	return info, nil
161: }
162: 
163: // PerformUpdate downloads and applies the update
164: // Uses atomic file replacement pattern for safe in-place updates
165: func (s *UpdateService) PerformUpdate(ctx context.Context) error {
166: 	info, err := s.CheckUpdate(ctx, true)
167: 	if err != nil {
168: 		return err
169: 	}
170: 
171: 	if !info.HasUpdate {
172: 		return ErrNoUpdateAvailable
173: 	}
174: 
175: 	return s.applyReleaseAssets(ctx, info.ReleaseInfo.Assets)
176: }
~~~

### 行 181–241

~~~text
181: func (s *UpdateService) applyReleaseAssets(ctx context.Context, releaseAssets []Asset) error {
182: 	// Find matching archive and checksum for current platform
183: 	archiveName := s.getArchiveName()
184: 	var downloadURL string
185: 	var checksumURL string
186: 
187: 	for _, asset := range releaseAssets {
188: 		if strings.Contains(asset.Name, archiveName) && !strings.HasSuffix(asset.Name, ".txt") {
189: 			downloadURL = asset.DownloadURL
190: 		}
191: 		if asset.Name == "checksums.txt" {
192: 			checksumURL = asset.DownloadURL
193: 		}
194: 	}
195: 
196: 	if downloadURL == "" {
197: 		return fmt.Errorf("no compatible release found for %s/%s", runtime.GOOS, runtime.GOARCH)
198: 	}
199: 
200: 	// SECURITY: Validate download URL is from trusted domain
201: 	if err := validateDownloadURL(downloadURL); err != nil {
202: 		return fmt.Errorf("invalid download URL: %w", err)
203: 	}
204: 	if checksumURL != "" {
205: 		if err := validateDownloadURL(checksumURL); err != nil {
206: 			return fmt.Errorf("invalid checksum URL: %w", err)
207: 		}
208: 	}
209: 
210: 	// Get current executable path
211: 	exePath, err := os.Executable()
212: 	if err != nil {
213: 		return fmt.Errorf("failed to get executable path: %w", err)
214: 	}
215: 	exePath, err = filepath.EvalSymlinks(exePath)
216: 	if err != nil {
217: 		return fmt.Errorf("failed to resolve symlinks: %w", err)
218: 	}
219: 
220: 	exeDir := filepath.Dir(exePath)
221: 
222: 	// Create temp directory in the SAME directory as executable
223: 	// This ensures os.Rename is atomic (same filesystem)
224: 	tempDir, err := os.MkdirTemp(exeDir, ".sub2api-update-*")
225: 	if err != nil {
226: 		return fmt.Errorf("failed to create temp dir: %w", err)
227: 	}
228: 	defer func() { _ = os.RemoveAll(tempDir) }()
229: 
230: 	// Download archive
231: 	archivePath := filepath.Join(tempDir, filepath.Base(downloadURL))
232: 	if err := s.downloadFile(ctx, downloadURL, archivePath); err != nil {
233: 		return fmt.Errorf("download failed: %w", err)
234: 	}
235: 
236: 	// Verify checksum if available
237: 	if checksumURL != "" {
238: 		if err := s.verifyChecksum(ctx, archivePath, checksumURL); err != nil {
239: 			return fmt.Errorf("checksum verification failed: %w", err)
240: 		}
241: 	}
~~~

### 行 254–304

~~~text
254: 	// Atomic replacement using rename pattern:
255: 	// 1. Rename current -> backup (atomic on Unix)
256: 	// 2. Rename new -> current (atomic on Unix, same filesystem)
257: 	// If step 2 fails, restore backup
258: 	backupPath := exePath + ".backup"
259: 
260: 	// Remove old backup if exists
261: 	_ = os.Remove(backupPath)
262: 
263: 	// Step 1: Move current binary to backup
264: 	if err := os.Rename(exePath, backupPath); err != nil {
265: 		return fmt.Errorf("backup failed: %w", err)
266: 	}
267: 
268: 	// Step 2: Move new binary to target location (atomic, same filesystem)
269: 	if err := os.Rename(newBinaryPath, exePath); err != nil {
270: 		// Restore backup on failure
271: 		if restoreErr := os.Rename(backupPath, exePath); restoreErr != nil {
272: 			return fmt.Errorf("replace failed and restore failed: %w (restore error: %v)", err, restoreErr)
273: 		}
274: 		return fmt.Errorf("replace failed (restored backup): %w", err)
275: 	}
276: 
277: 	// Success - backup file is kept for rollback capability
278: 	// It will be cleaned up on next successful update
279: 	return nil
280: }
281: 
282: // Rollback restores the previous version
283: func (s *UpdateService) Rollback() error {
284: 	exePath, err := os.Executable()
285: 	if err != nil {
286: 		return fmt.Errorf("failed to get executable path: %w", err)
287: 	}
288: 	exePath, err = filepath.EvalSymlinks(exePath)
289: 	if err != nil {
290: 		return fmt.Errorf("failed to resolve symlinks: %w", err)
291: 	}
292: 
293: 	backupFile := exePath + ".backup"
294: 	if _, err := os.Stat(backupFile); os.IsNotExist(err) {
295: 		return fmt.Errorf("no backup found")
296: 	}
297: 
298: 	// Replace current with backup
299: 	if err := os.Rename(backupFile, exePath); err != nil {
300: 		return fmt.Errorf("rollback failed: %w", err)
301: 	}
302: 
303: 	return nil
304: }
~~~

### 行 326–361

~~~text
326: // RollbackToVersion downloads and installs a specific older version.
327: // The target must be one of the versions returned by ListRollbackVersions;
328: // anything else (including the current version) is rejected.
329: func (s *UpdateService) RollbackToVersion(ctx context.Context, version string) error {
330: 	target := strings.TrimPrefix(strings.TrimSpace(version), "v")
331: 	if target == "" {
332: 		return ErrRollbackVersionNotAllowed
333: 	}
334: 
335: 	releases, err := s.fetchRollbackCandidates(ctx)
336: 	if err != nil {
337: 		return err
338: 	}
339: 
340: 	var match *GitHubRelease
341: 	for _, r := range releases {
342: 		if strings.TrimPrefix(r.TagName, "v") == target {
343: 			match = r
344: 			break
345: 		}
346: 	}
347: 	if match == nil {
348: 		return ErrRollbackVersionNotAllowed
349: 	}
350: 
351: 	assets := make([]Asset, len(match.Assets))
352: 	for i, a := range match.Assets {
353: 		assets[i] = Asset{
354: 			Name:        a.Name,
355: 			DownloadURL: a.BrowserDownloadURL,
356: 			Size:        a.Size,
357: 		}
358: 	}
359: 
360: 	return s.applyReleaseAssets(ctx, assets)
361: }
~~~

### 行 439–443

~~~text
439: func (s *UpdateService) getArchiveName() string {
440: 	osName := runtime.GOOS
441: 	arch := runtime.GOARCH
442: 	return fmt.Sprintf("%s_%s", osName, arch)
443: }
~~~

## U04 — backend/internal/handler/admin/system_handler.go

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/handler/admin/system_handler.go>)

### 行 26–44

~~~text
26: // manifest fetch plus a large binary download over slow links. It must stay
27: // above the GitHub download client timeout (10 minutes) so the download owns
28: // its own deadline.
29: const systemUpdateTimeout = 15 * time.Minute
30: 
31: // systemUpdateContext detaches a long-running update/rollback from the HTTP
32: // request lifetime. Browsers and reverse proxies commonly abort idle requests
33: // after 30-60s (axios default, nginx proxy_read_timeout), which canceled
34: // c.Request.Context() mid-download and killed the update with
35: // "download failed: context canceled" (#4504). The swap keeps running after a
36: // client disconnect; a later retry then hits the system operation lock or
37: // reports "Already up to date".
38: func systemUpdateContext(ctx context.Context) (context.Context, context.CancelFunc) {
39: 	base := context.Background()
40: 	if ctx != nil {
41: 		base = context.WithoutCancel(ctx)
42: 	}
43: 	return context.WithTimeout(base, systemUpdateTimeout)
44: }
~~~

### 行 63–85

~~~text
63: // GET /api/v1/admin/system/version
64: func (h *SystemHandler) GetVersion(c *gin.Context) {
65: 	info, _ := h.updateSvc.CheckUpdate(c.Request.Context(), false)
66: 	response.Success(c, gin.H{
67: 		"version": info.CurrentVersion,
68: 	})
69: }
70: 
71: // CheckUpdates checks for available updates
72: // GET /api/v1/admin/system/check-updates
73: func (h *SystemHandler) CheckUpdates(c *gin.Context) {
74: 	force := c.Query("force") == "true"
75: 	info, err := h.updateSvc.CheckUpdate(c.Request.Context(), force)
76: 	if err != nil {
77: 		response.Error(c, http.StatusInternalServerError, err.Error())
78: 		return
79: 	}
80: 	response.Success(c, info)
81: }
82: 
83: // PerformUpdate downloads and applies the update
84: // POST /api/v1/admin/system/update
85: func (h *SystemHandler) PerformUpdate(c *gin.Context) {
~~~

### 行 88–134

~~~text
88: 	executeAdminIdempotentJSON(c, "admin.system.update", payload, service.DefaultSystemOperationIdempotencyTTL(), func(ctx context.Context) (any, error) {
89: 		lock, release, err := h.acquireSystemLock(ctx, operationID)
90: 		if err != nil {
91: 			return nil, err
92: 		}
93: 		var releaseReason string
94: 		succeeded := false
95: 		defer func() {
96: 			release(releaseReason, succeeded)
97: 		}()
98: 
99: 		updateCtx, cancel := systemUpdateContext(ctx)
100: 		defer cancel()
101: 
102: 		if err := h.updateSvc.PerformUpdate(updateCtx); err != nil {
103: 			if errors.Is(err, service.ErrNoUpdateAvailable) {
104: 				info, checkErr := h.updateSvc.CheckUpdate(updateCtx, false)
105: 				if checkErr != nil {
106: 					releaseReason = "SYSTEM_UPDATE_FAILED"
107: 					return nil, checkErr
108: 				}
109: 				succeeded = true
110: 				return gin.H{
111: 					"message":            "Already up to date",
112: 					"already_up_to_date": true,
113: 					"current_version":    info.CurrentVersion,
114: 					"latest_version":     info.LatestVersion,
115: 					"operation_id":       lock.OperationID(),
116: 				}, nil
117: 			}
118: 			releaseReason = "SYSTEM_UPDATE_FAILED"
119: 			return nil, err
120: 		}
121: 		succeeded = true
122: 
123: 		return gin.H{
124: 			"message":      "Update completed. Please restart the service.",
125: 			"need_restart": true,
126: 			"operation_id": lock.OperationID(),
127: 		}, nil
128: 	})
129: }
130: 
131: // GetRollbackVersions lists versions available for rollback
132: // GET /api/v1/admin/system/rollback-versions
133: func (h *SystemHandler) GetRollbackVersions(c *gin.Context) {
134: 	versions, err := h.updateSvc.ListRollbackVersions(c.Request.Context())
~~~

### 行 149–218

~~~text
149: func (h *SystemHandler) Rollback(c *gin.Context) {
150: 	var req struct {
151: 		Version string `json:"version"`
152: 	}
153: 	if c.Request.Body != nil && c.Request.ContentLength > 0 {
154: 		if err := c.ShouldBindJSON(&req); err != nil {
155: 			response.Error(c, http.StatusBadRequest, "invalid request body")
156: 			return
157: 		}
158: 	}
159: 	targetVersion := strings.TrimSpace(req.Version)
160: 
161: 	operation := "rollback"
162: 	if targetVersion != "" {
163: 		operation = "rollback:" + targetVersion
164: 	}
165: 	operationID := buildSystemOperationID(c, operation)
166: 	payload := gin.H{"operation_id": operationID, "version": targetVersion}
167: 	executeAdminIdempotentJSON(c, "admin.system.rollback", payload, service.DefaultSystemOperationIdempotencyTTL(), func(ctx context.Context) (any, error) {
168: 		lock, release, err := h.acquireSystemLock(ctx, operationID)
169: 		if err != nil {
170: 			return nil, err
171: 		}
172: 		var releaseReason string
173: 		succeeded := false
174: 		defer func() {
175: 			release(releaseReason, succeeded)
176: 		}()
177: 
178: 		if targetVersion != "" {
179: 			// 指定版本回退同样要下载完整二进制，与更新一样和请求生命周期解耦。
180: 			rollbackCtx, cancel := systemUpdateContext(ctx)
181: 			defer cancel()
182: 			err = h.updateSvc.RollbackToVersion(rollbackCtx, targetVersion)
183: 		} else {
184: 			err = h.updateSvc.Rollback()
185: 		}
186: 		if err != nil {
187: 			releaseReason = "SYSTEM_ROLLBACK_FAILED"
188: 			return nil, err
189: 		}
190: 		succeeded = true
191: 
192: 		return gin.H{
193: 			"message":      "Rollback completed. Please restart the service.",
194: 			"need_restart": true,
195: 			"version":      targetVersion,
196: 			"operation_id": lock.OperationID(),
197: 		}, nil
198: 	})
199: }
200: 
201: // RestartService restarts the systemd service
202: // POST /api/v1/admin/system/restart
203: func (h *SystemHandler) RestartService(c *gin.Context) {
204: 	operationID := buildSystemOperationID(c, "restart")
205: 	payload := gin.H{"operation_id": operationID}
206: 	executeAdminIdempotentJSON(c, "admin.system.restart", payload, service.DefaultSystemOperationIdempotencyTTL(), func(ctx context.Context) (any, error) {
207: 		lock, release, err := h.acquireSystemLock(ctx, operationID)
208: 		if err != nil {
209: 			return nil, err
210: 		}
211: 		succeeded := false
212: 		defer func() {
213: 			release("", succeeded)
214: 		}()
215: 
216: 		// Schedule service restart in background after sending response
217: 		// This ensures the client receives the success response before the service restarts
218: 		go func() {
~~~

## U05 — backend/internal/repository/ent.go

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/ent.go>)

### 行 133–156

~~~text
133: 	// 确保数据库 schema 已准备就绪。
134: 	// SQL 迁移文件是 schema 的权威来源（source of truth）。
135: 	// 这种方式比 Ent 的自动迁移更可控，支持复杂的迁移场景。
136: 	migrationCtx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
137: 	defer cancel()
138: 	if err := initializeDatabaseWithRetry(migrationCtx, func(ctx context.Context) error {
139: 		return applyMigrationsFS(ctx, drv.DB(), migrations.FS)
140: 	}); err != nil {
141: 		_ = drv.Close() // 迁移失败时关闭驱动，避免资源泄露
142: 		return nil, nil, err
143: 	}
144: 
145: 	// 创建 Ent 客户端，绑定到已配置的数据库驱动。
146: 	client := ent.NewClient(ent.Driver(drv))
147: 
148: 	// 启动阶段：从配置或数据库中确保系统密钥可用。
149: 	if err := ensureBootstrapSecrets(migrationCtx, client, cfg); err != nil {
150: 		_ = client.Close()
151: 		return nil, nil, err
152: 	}
153: 
154: 	// 在密钥补齐后执行完整配置校验，避免空 jwt.secret 导致服务运行时失败。
155: 	if err := cfg.Validate(); err != nil {
156: 		_ = client.Close()
~~~

## U06 — backend/internal/repository/migrations_runner.go

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/migrations_runner.go>)

### 行 18–29

~~~text
18: // schemaMigrationsTableDDL 定义迁移记录表的 DDL。
19: // 该表用于跟踪已应用的迁移文件及其校验和。
20: // - filename: 迁移文件名，作为主键唯一标识每个迁移
21: // - checksum: 文件内容的 SHA256 哈希值，用于检测迁移文件是否被篡改
22: // - applied_at: 迁移应用时间戳
23: const schemaMigrationsTableDDL = `
24: CREATE TABLE IF NOT EXISTS schema_migrations (
25: 	filename   TEXT PRIMARY KEY,
26: 	checksum   TEXT NOT NULL,
27: 	applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
28: );
29: `
~~~

### 行 48–53

~~~text
48: // migrationsAdvisoryLockID 是用于序列化迁移操作的 PostgreSQL Advisory Lock ID。
49: // 在多实例部署场景下，该锁确保同一时间只有一个实例执行迁移。
50: // 任何稳定的 int64 值都可以，只要不与同一数据库中的其他锁冲突即可。
51: const migrationsAdvisoryLockID int64 = 694208311321144027
52: const migrationsLockRetryInterval = 500 * time.Millisecond
53: const nonTransactionalMigrationSuffix = "_notx.sql"
~~~

### 行 141–168

~~~text
141: func applyMigrationsFS(ctx context.Context, db *sql.DB, fsys fs.FS) error {
142: 	if db == nil {
143: 		return errors.New("nil sql db")
144: 	}
145: 
146: 	// 获取分布式锁，确保多实例部署时只有一个实例执行迁移。
147: 	// 这是 PostgreSQL 特有的 Advisory Lock 机制。
148: 	lockConn, err := db.Conn(ctx)
149: 	if err != nil {
150: 		return fmt.Errorf("acquire migrations lock connection: %w", err)
151: 	}
152: 	defer func() { _ = lockConn.Close() }()
153: 	if err := pgAdvisoryLock(ctx, lockConn); err != nil {
154: 		return err
155: 	}
156: 	defer func() {
157: 		// 无论迁移是否成功，都要释放锁。
158: 		// 独立超时确保原 ctx 取消后仍会尝试释放，但数据库链路异常不会
159: 		// 无限阻塞进程退出。
160: 		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
161: 		defer cancel()
162: 		_ = pgAdvisoryUnlock(unlockCtx, lockConn)
163: 	}()
164: 
165: 	// 创建迁移记录表（如果不存在）。
166: 	// 该表记录所有已应用的迁移及其校验和。
167: 	if _, err := lockConn.ExecContext(ctx, schemaMigrationsTableDDL); err != nil {
168: 		return fmt.Errorf("create schema_migrations: %w", err)
~~~

### 行 198–223

~~~text
198: 		sum := sha256.Sum256([]byte(content))
199: 		checksum := hex.EncodeToString(sum[:])
200: 
201: 		// 检查该迁移是否已经应用
202: 		var existing string
203: 		rowErr := lockConn.QueryRowContext(ctx, "SELECT checksum FROM schema_migrations WHERE filename = $1", name).Scan(&existing)
204: 		if rowErr == nil {
205: 			// 迁移已应用，验证校验和是否匹配
206: 			if existing != checksum {
207: 				// 兼容特定历史误改场景（仅白名单规则），其余仍保持严格不可变约束。
208: 				if isMigrationChecksumCompatible(name, existing, checksum) {
209: 					continue
210: 				}
211: 				// 校验和不匹配意味着迁移文件在应用后被修改，这是危险的。
212: 				// 正确的做法是创建新的迁移文件来进行变更。
213: 				return fmt.Errorf(
214: 					"migration %s checksum mismatch (db=%s file=%s)\n"+
215: 						"This means the migration file was modified after being applied to the database.\n"+
216: 						"Solutions:\n"+
217: 						"  1. Revert to original: git log --oneline -- migrations/%s && git checkout <commit> -- migrations/%s\n"+
218: 						"  2. For new changes, create a new migration file instead of modifying existing ones\n"+
219: 						"Note: Modifying applied migrations breaks the immutability principle and can cause inconsistencies across environments",
220: 					name, existing, checksum, name, name,
221: 				)
222: 			}
223: 			continue // 迁移已应用且校验和匹配，跳过
~~~

### 行 229–283

~~~text
229: 		nonTx, err := validateMigrationExecutionMode(name, content)
230: 		if err != nil {
231: 			return fmt.Errorf("validate migration %s: %w", name, err)
232: 		}
233: 
234: 		if nonTx {
235: 			if err := prepareNonTransactionalMigration(ctx, lockConn, name); err != nil {
236: 				return fmt.Errorf("prepare migration %s: %w", name, err)
237: 			}
238: 
239: 			// *_notx.sql：用于 CREATE/DROP INDEX CONCURRENTLY 场景，必须非事务执行。
240: 			// 逐条语句执行，避免将多条 CONCURRENTLY 语句放入同一个隐式事务块。
241: 			statements := splitSQLStatements(content)
242: 			for i, stmt := range statements {
243: 				trimmed := strings.TrimSpace(stmt)
244: 				if trimmed == "" {
245: 					continue
246: 				}
247: 				if stripSQLLineComment(trimmed) == "" {
248: 					continue
249: 				}
250: 				if _, err := lockConn.ExecContext(ctx, trimmed); err != nil {
251: 					return fmt.Errorf("apply migration %s (non-tx statement %d): %w", name, i+1, err)
252: 				}
253: 			}
254: 			if _, err := lockConn.ExecContext(ctx, "INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)", name, checksum); err != nil {
255: 				return fmt.Errorf("record migration %s (non-tx): %w", name, err)
256: 			}
257: 			continue
258: 		}
259: 
260: 		// 默认迁移在事务中执行，确保原子性：要么完全成功，要么完全回滚。
261: 		tx, err := lockConn.BeginTx(ctx, nil)
262: 		if err != nil {
263: 			return fmt.Errorf("begin migration %s: %w", name, err)
264: 		}
265: 
266: 		// 执行迁移 SQL
267: 		if _, err := tx.ExecContext(ctx, content); err != nil {
268: 			_ = tx.Rollback()
269: 			return fmt.Errorf("apply migration %s: %w", name, err)
270: 		}
271: 
272: 		// 记录迁移已完成，保存文件名和校验和
273: 		if _, err := tx.ExecContext(ctx, "INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)", name, checksum); err != nil {
274: 			_ = tx.Rollback()
275: 			return fmt.Errorf("record migration %s: %w", name, err)
276: 		}
277: 
278: 		// 提交事务
279: 		if err := tx.Commit(); err != nil {
280: 			_ = tx.Rollback()
281: 			return fmt.Errorf("commit migration %s: %w", name, err)
282: 		}
283: 	}
~~~

## U07 — backend/internal/config/config.go

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/config/config.go>)

### 行 1919–1930

~~~text
1919: func load(allowMissingJWTSecret bool) (*Config, error) {
1920: 	viper.SetConfigName("config")
1921: 	viper.SetConfigType("yaml")
1922: 	configureConfigSource(viper.SetConfigFile, viper.AddConfigPath)
1923: 
1924: 	// 环境变量支持
1925: 	viper.AutomaticEnv()
1926: 	viper.SetEnvKeyReplacer(strings.NewReplacer(".", "_"))
1927: 	if tz, ok := os.LookupEnv("TZ"); ok && strings.TrimSpace(tz) != "" {
1928: 		// AutomaticEnv 会先把 timezone 映射到 TIMEZONE；显式 Set 保证标准 TZ 变量优先。
1929: 		viper.Set("timezone", strings.TrimSpace(tz))
1930: 	}
~~~

### 行 2117–2135

~~~text
2117: func configureConfigSource(setConfigFile, addConfigPath func(string)) {
2118: 	if configFile := strings.TrimSpace(os.Getenv("CONFIG_FILE")); configFile != "" {
2119: 		setConfigFile(configFile)
2120: 		return
2121: 	}
2122: 
2123: 	// Add config paths in priority order.
2124: 	if dataDir := strings.TrimSpace(os.Getenv("DATA_DIR")); dataDir != "" {
2125: 		addConfigPath(dataDir)
2126: 	}
2127: 	addConfigPath("/app/data")
2128: 	addConfigPath(".")
2129: 	addConfigPath("./config")
2130: 	addConfigPath("/etc/sub2api")
2131: }
2132: 
2133: func setDefaults() {
2134: 	viper.SetDefault("run_mode", RunModeStandard)
2135: 	viper.SetDefault("gateway.min_output_tokens", 128)
~~~

## U08 — deploy/config.example.yaml

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/config.example.yaml>)

### 行 14–22

~~~text
14:   # Bind address (0.0.0.0 for all interfaces)
15:   # 绑定地址（0.0.0.0 表示监听所有网络接口）
16:   host: "0.0.0.0"
17:   # Port to listen on
18:   # 监听端口
19:   port: 8080
20:   # Mode: "debug" for development, "release" for production
21:   # 运行模式："debug" 用于开发，"release" 用于生产环境
22:   mode: "release"
~~~

### 行 41–48

~~~text
41:   # Set [] explicitly to disable forwarded-IP trust in high-security mode.
42:   # security.trust_forwarded_ip_for_api_key_acl=false 时使用的可信代理。
43:   # 只填写直接连接 Sub2API 的精确代理地址；显式设置 [] 可在高安全模式下
44:   # 禁用转发 IP 信任。
45:   trusted_proxies:
46:     - 127.0.0.1/32
47:     - ::1/128
48:   # Global max request body size in bytes (default: 256MB)
~~~

### 行 139–145

~~~text
139: # =============================================================================
140: security:
141:   # Legacy compatibility switch. When true, raw forwarded headers take over
142:   # server.trusted_proxies. Set false to enforce the trusted proxy chain above.
143:   # 旧版兼容开关。开启时原始转发头会接管 server.trusted_proxies；关闭后严格
144:   # 使用上方配置的可信代理链。示例配置采用高安全模式。
145:   trust_forwarded_ip_for_api_key_acl: false
~~~

### 行 489–498

~~~text
489:   grok:
490:     # Email/password OAuth is off by default and hidden in the admin UI.
491:     # Setting true enables POST /admin/grok/oauth/password (password → SSO → Build OAuth).
492:     # Prefer SSO cookie, browser OAuth, or refresh_token re-auth in production.
493:     password_auth_enabled: false
494:     free_quota_soft_gate_enabled: true
495:     free_quota_token_limit: 500000
496:     free_quota_soft_gate_percent: 95
497:     free_quota_window_hours: 24
498:     # Stats cache for free-tier soft gate. Hot path never waits on DB: misses
~~~

### 行 808–883

~~~text
808: dashboard_aggregation:
809:   # Enable aggregation job
810:   # 启用聚合作业
811:   enabled: true
812:   # Refresh interval (seconds)
813:   # 刷新间隔（秒）
814:   interval_seconds: 60
815:   # Lookback window (seconds) for late-arriving data
816:   # 回看窗口（秒），处理迟到数据
817:   lookback_seconds: 120
818:   # Allow manual backfill
819:   # 允许手动回填
820:   backfill_enabled: false
821:   # Backfill max range (days)
822:   # 回填最大跨度（天）
823:   backfill_max_days: 31
824:   # Recompute recent N days on startup
825:   # 启动时重算最近 N 天
826:   recompute_days: 2
827:   # Retention windows (days)
828:   # 保留窗口（天）
829:   retention:
830:     # Raw usage_logs retention
831:     # 原始 usage_logs 保留天数
832:     usage_logs_days: 90
833:     # Hourly aggregation retention
834:     # 小时聚合保留天数
835:     hourly_days: 180
836:     # Daily aggregation retention
837:     # 日聚合保留天数
838:     daily_days: 730
839: 
840: # =============================================================================
841: # Usage Cleanup Task Configuration
842: # 使用记录清理任务配置（重启生效）
843: # =============================================================================
844: usage_cleanup:
845:   # Enable cleanup task worker
846:   # 启用清理任务执行器
847:   enabled: true
848:   # Max date range (days) per task
849:   # 单次任务最大时间跨度（天）
850:   max_range_days: 31
851:   # Batch delete size
852:   # 单批删除数量
853:   batch_size: 5000
854:   # Worker interval (seconds)
855:   # 执行器轮询间隔（秒）
856:   worker_interval_seconds: 10
857:   # Task execution timeout (seconds)
858:   # 单次任务最大执行时长（秒）
859:   task_timeout_seconds: 1800
860: 
861: # =============================================================================
862: # HTTP 写接口幂等配置
863: # Idempotency Configuration
864: # =============================================================================
865: idempotency:
866:   # Observe-only 模式：
867:   # true: 观察期，不带 Idempotency-Key 仍放行（但会记录）
868:   # false: 强制期，不带 Idempotency-Key 直接拒绝（仅对接入幂等保护的接口生效）
869:   observe_only: true
870:   # 关键写接口幂等记录 TTL（秒）
871:   default_ttl_seconds: 86400
872:   # 系统操作接口（update/rollback/restart）幂等记录 TTL（秒）
873:   system_operation_ttl_seconds: 3600
874:   # processing 锁超时（秒）
875:   processing_timeout_seconds: 30
876:   # 可重试失败退避窗口（秒）
877:   failed_retry_backoff_seconds: 5
878:   # 持久化响应体最大长度（字节）
879:   max_stored_response_len: 65536
880:   # 过期幂等记录清理周期（秒）
881:   cleanup_interval_seconds: 60
882:   # 每轮清理最大删除条数
883:   cleanup_batch_size: 500
~~~

### 行 978–1005

~~~text
978: jwt:
979:   # IMPORTANT: Change this to a random string in production!
980:   # 重要：生产环境中请更改为随机字符串！
981:   # Generate with / 生成命令: openssl rand -hex 32
982:   secret: "change-this-to-a-secure-random-string"
983:   # Token expiration time in hours (max 168)
984:   # 令牌过期时间（小时，最大 168）
985:   expire_hour: 24
986:   # Access Token 过期时间（分钟）
987:   # 优先级说明：
988:   # - >0: 按分钟生效（优先于 expire_hour）
989:   # - =0: 回退使用 expire_hour
990:   access_token_expire_minutes: 0
991: 
992: # =============================================================================
993: # TOTP (2FA) Configuration
994: # TOTP 双因素认证配置
995: # =============================================================================
996: totp:
997:   # IMPORTANT: Set a fixed encryption key for TOTP secrets.
998:   # 重要：设置固定的 TOTP 加密密钥。
999:   # If left empty, a random key will be generated on each startup, causing all
1000:   # existing TOTP configurations to become invalid (users won't be able to
1001:   # login with 2FA).
1002:   # 如果留空，每次启动将生成随机密钥，导致现有的 TOTP 配置失效（用户无法使用
1003:   # 双因素认证登录）。
1004:   # Generate with / 生成命令: openssl rand -hex 32
1005:   encryption_key: ""
~~~

## U09 — deploy/EDGE_SECURITY.md

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/deploy/EDGE_SECURITY.md>)

### 行 126–163

~~~text
126: ## Trusted client IPs
127: 
128: `security.trust_forwarded_ip_for_api_key_acl` is enabled by default for upgrade
129: compatibility. While enabled, raw forwarding headers take over client-IP
130: resolution for logs and security-sensitive paths. Custom headers from
131: `security.forwarded_client_ip_headers` are checked in configured order before
132: the built-in `CF-Connecting-IP`, `X-Real-IP`, and `X-Forwarded-For` fallback.
133: Header names are case-insensitive, normalized when loaded, de-duplicated, and
134: limited to 16 unique valid HTTP field names. Header values must contain IP
135: literals; comma-separated values are supported, invalid entries are skipped,
136: and public addresses are preferred over private fallback addresses.
137: 
138: The list can be supplied in YAML or with the comma-separated environment
139: variable `SECURITY_FORWARDED_CLIENT_IP_HEADERS`; an explicitly empty environment
140: value clears YAML values. It is also editable from the admin security settings
141: and updates at runtime without a restart. A request snapshots the switch and
142: header list together, so one request cannot mix old and new settings. Custom
143: headers are ignored completely when the switch is disabled. In that mode Gin's
144: `server.trusted_proxies` chain is authoritative: configure only the exact
145: CIDR/IP addresses that connect directly to Sub2API. An explicit empty list
146: trusts no forwarded client IPs.
147: 
148: On the first upgrade to this mode, a legacy `false` value is changed to `true`
149: only when `server.trusted_proxies` was not explicitly configured; explicit
150: proxy policies remain in secure mode. New installations persist the configured
151: custom header list during database initialization. Existing installations
152: backfill a missing database value from the YAML configuration. A hidden
153: migration marker prevents later administrator changes from being overwritten.
154: If settings cannot be read or the persisted custom-header list is malformed,
155: the process fails closed to trusted-proxy mode with no custom headers. If a
156: migration write fails, the computed mode remains active for the current process
157: and startup records a warning.
158: 
159: Compatibility takeover accepts forwarded headers without validating the direct
160: peer, including any configured custom header. Protect the origin from direct
161: access while it is enabled. A CDN deployment must firewall the origin so only
162: the CDN or load balancer can reach it, and that proxy must overwrite every
163: trusted client-IP header rather than append an untrusted client value.
~~~

### 行 244–302

~~~text
244: ## Caddy and CDN
245: 
246: The bundled `deploy/Caddyfile` sets a 64 KiB header limit, a 10-second header
247: timeout, a 256 MiB absolute body limit, and overwrites forwarded addresses from
248: the TCP peer. It is therefore a direct-to-Caddy baseline. Do not use its
249: `{remote_host}` forwarding lines unchanged behind a CDN: all clients would be
250: attributed to a CDN egress address, collapsing rejection aggregation and the
251: invalid-auth limiter onto unrelated users.
252: 
253: The bundled Caddy configuration leaves `flush_interval` unset so Caddy can
254: automatically flush `text/event-stream` responses while still propagating
255: client cancellation upstream. Do not set it globally: positive values can add
256: streaming latency, while Caddy 2.6.2's special `-1` mode also causes
257: reverse-proxied requests to continue after clients disconnect. The
258: configuration uses an explicit response content-type list for compression. Do
259: not replace that list with `text/*` or the shorthand `encode gzip zstd`: both
260: match `text/event-stream` and can buffer SSE until the response ends. Keep
261: streaming responses uncompressed while retaining compression for the web UI,
262: JSON, and static assets.
263: 
264: For a CDN deployment, first firewall the origin so only current CDN egress
265: CIDRs can connect. Then configure those exact ranges as Caddy trusted proxies
266: and derive upstream headers from Caddy's parsed `{client_ip}`. For example:
267: 
268: ```caddyfile
269: {
270: 	servers {
271: 		trusted_proxies static 192.0.2.0/24 2001:db8:1234::/48
272: 		trusted_proxies_strict
273: 		client_ip_headers CF-Connecting-IP X-Forwarded-For
274: 	}
275: }
276: 
277: api.example.com {
278: 	reverse_proxy 127.0.0.1:8080 {
279: 		header_up X-Real-IP {client_ip}
280: 		header_up X-Forwarded-For {client_ip}
281: 	}
282: }
283: ```
284: 
285: Replace the documentation ranges with the CDN's published, automatically
286: maintained egress ranges. `CF-Connecting-IP` is safe here only because direct
287: origin access is blocked and Caddy trusts only those TCP peers. Configure
288: Sub2API `server.trusted_proxies` with the Caddy address/private subnet so the
289: application accepts only Caddy's rewritten headers.
290: 
291: Caddy core does not provide a general request-rate limiter; use a trusted
292: CDN/WAF, a supported rate-limit module, or host firewall controls.
293: 
294: At a CDN/WAF, configure connection limits, header/body limits, bot challenges,
295: and per-IP/ASN rates before traffic reaches the origin. Allow origin ingress
296: only from CDN egress CIDRs or a private load balancer. Keep the application port
297: off the public Internet.
298: 
299: ## DDoS boundary
300: 
301: Application checks reduce amplification after a connection reaches Go. They
302: cannot absorb volumetric attacks, TLS floods, bandwidth saturation, or a large
~~~

## U10 — backend/internal/pkg/sysutil/restart.go

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/pkg/sysutil/restart.go>)

### 行 11–38

~~~text
11: // RestartService triggers a service restart by gracefully exiting.
12: //
13: // This relies on systemd's Restart=always configuration to automatically
14: // restart the service after it exits. This is the industry-standard approach:
15: //   - Simple and reliable
16: //   - No sudo permissions needed
17: //   - No complex process management
18: //   - Leverages systemd's native restart capability
19: //
20: // Prerequisites:
21: //   - Linux OS with systemd
22: //   - Service configured with Restart=always in systemd unit file
23: func RestartService() error {
24: 	if runtime.GOOS != "linux" {
25: 		log.Println("Service restart via exit only works on Linux with systemd")
26: 		return nil
27: 	}
28: 
29: 	log.Println("Initiating service restart by graceful exit...")
30: 	log.Println("systemd will automatically restart the service (Restart=always)")
31: 
32: 	// Give a moment for logs to flush and response to be sent
33: 	go func() {
34: 		time.Sleep(100 * time.Millisecond)
35: 		os.Exit(0)
36: 	}()
37: 
38: 	return nil
~~~

## U11 — backend/cmd/server/main.go

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/cmd/server/main.go>)

### 行 59–89

~~~text
59: 	// Parse command line flags
60: 	setupMode := flag.Bool("setup", false, "Run setup wizard in CLI mode")
61: 	showVersion := flag.Bool("version", false, "Show version information")
62: 	flag.Parse()
63: 
64: 	if *showVersion {
65: 		log.Printf("Sub2API %s (commit: %s, built: %s)\n", Version, Commit, Date)
66: 		return
67: 	}
68: 
69: 	// CLI setup mode
70: 	if *setupMode {
71: 		if err := setup.RunCLI(); err != nil {
72: 			log.Fatalf("Setup failed: %v", err)
73: 		}
74: 		return
75: 	}
76: 
77: 	// Check if setup is needed
78: 	if setup.NeedsSetup() {
79: 		// Check if auto-setup is enabled (for Docker deployment)
80: 		if setup.AutoSetupEnabled() {
81: 			log.Println("Auto setup mode enabled...")
82: 			if err := setup.AutoSetupFromEnv(); err != nil {
83: 				log.Fatalf("Auto setup failed: %v", err)
84: 			}
85: 			// Continue to main server after auto-setup
86: 		} else {
87: 			log.Println("First run detected, starting setup wizard...")
88: 			runSetupServer()
89: 			return
~~~

### 行 178–194

~~~text
178: 	log.Printf("Server started on %s", app.Server.Addr)
179: 
180: 	// 等待中断信号
181: 	quit := make(chan os.Signal, 1)
182: 	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
183: 	<-quit
184: 
185: 	log.Println("Shutting down server...")
186: 
187: 	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
188: 	defer cancel()
189: 
190: 	if err := app.Server.Shutdown(ctx); err != nil {
191: 		log.Printf("Server forced to shutdown: %v", err)
192: 	}
193: 
194: 	log.Println("Server exited")
~~~

## U12 — backend/internal/repository/security_secret_bootstrap.go

[锁定来源](<https://github.com/Wei-Shaw/sub2api/blob/f53641e53c8da5efd959595c1eac696bdc0a3a57/backend/internal/repository/security_secret_bootstrap.go>)

### 行 27–57

~~~text
27: func ensureBootstrapSecrets(ctx context.Context, client *ent.Client, cfg *config.Config) error {
28: 	if client == nil {
29: 		return fmt.Errorf("nil ent client")
30: 	}
31: 	if cfg == nil {
32: 		return fmt.Errorf("nil config")
33: 	}
34: 
35: 	cfg.JWT.Secret = strings.TrimSpace(cfg.JWT.Secret)
36: 	if cfg.JWT.Secret != "" {
37: 		storedSecret, err := createSecuritySecretIfAbsent(ctx, client, securitySecretKeyJWT, cfg.JWT.Secret)
38: 		if err != nil {
39: 			return fmt.Errorf("persist jwt secret: %w", err)
40: 		}
41: 		if storedSecret != cfg.JWT.Secret {
42: 			log.Println("Warning: configured JWT secret mismatches persisted value; using persisted secret for cross-instance consistency.")
43: 		}
44: 		cfg.JWT.Secret = storedSecret
45: 		return nil
46: 	}
47: 
48: 	secret, created, err := getOrCreateGeneratedSecuritySecret(ctx, client, securitySecretKeyJWT, 32)
49: 	if err != nil {
50: 		return fmt.Errorf("ensure jwt secret: %w", err)
51: 	}
52: 	cfg.JWT.Secret = secret
53: 
54: 	if created {
55: 		log.Println("Warning: JWT secret auto-generated and persisted to database. Consider rotating to a managed secret for production.")
56: 	}
57: 	return nil
~~~

