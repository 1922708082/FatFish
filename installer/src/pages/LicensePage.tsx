import { useEffect } from "react";
import { useTranslation } from "react-i18next";

export default function LicensePage({ onAgreed }: { onAgreed: (v: boolean) => void }) {
  const { t } = useTranslation();

  useEffect(() => {
    onAgreed(true);
  }, [onAgreed]);

  return (
    <div
      style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}
    >
      <h2 className="page-title">{t("license_title")}</h2>
      <p className="page-subtitle">{t("license_desc")}</p>

      <div className="license-scroll">
        <p style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>小肥鱼（FatFish）最终用户许可协议</p>
        <p style={{ color: "rgba(255, 255, 255, 0.5)", marginBottom: 6 }}>版本 6.0.0 · 最后更新日期：2026年12月</p>
        <hr style={{ border: "none", borderTop: "1px solid rgba(255, 255, 255, 0.15)", margin: "12px 0" }} />

        <p style={{ fontWeight: 600, marginTop: 10 }}>重要提示</p>
        <p>请仔细阅读本协议的全部条款和条件。安装或使用本软件即表示您同意受本协议的约束。如果您不同意本协议的任何条款，请不要安装或使用本软件。</p>
        <hr style={{ border: "none", borderTop: "1px solid rgba(255, 255, 255, 0.15)", margin: "12px 0" }} />

        <h3 style={{ fontSize: 15, fontWeight: 700, margin: "16px 0 8px" }}>一、软件许可</h3>
        <p style={{ fontWeight: 600, marginTop: 8 }}>1.1 许可性质</p>
        <p>本软件是 <strong>NexBox</strong> 的衍生作品，采用 <strong>GNU Affero 通用公共许可证第 3 版（AGPL-3.0）</strong> 发布，是自由软件。</p>
        <p>本软件由多个部分组成，各部分原始许可如下：</p>
        <p>- 源自 NexBox 的代码：GPL-3.0</p>
        <p>- nx-dl-engine 下载引擎（核心算法源自 FluxDown）：AGPL-3.0</p>
        <p>- 本衍生作品的修改与新增代码：AGPL-3.0</p>
        <p>依据 GPLv3 第 13 条与 AGPLv3 第 13 条，上述部分组合而成的作品<strong>整体以 AGPL-3.0 分发</strong>。许可证全文见安装目录下的 LICENSE、LICENSE-GPL-3.0 与 NOTICE 文件。</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>1.2 您的权利</p>
        <p>在遵守 AGPL-3.0 条款的前提下，您享有以下权利：</p>
        <p>- <strong>使用自由</strong>：可以出于任何目的使用本软件，包括个人、教育、商业等用途</p>
        <p>- <strong>复制自由</strong>：可以自由复制和分发本软件的副本</p>
        <p>- <strong>修改自由</strong>：可以修改本软件的源代码，以适应您的需求</p>
        <p>- <strong>分发修改版的自由</strong>：可以分发修改后的版本，但必须同样采用 AGPL-3.0 协议</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>1.3 源代码获取</p>
        <p>本软件的完整源代码随发布提供。若您通过二进制形式获得本软件，有权依据 AGPL-3.0 第 6 条以合理成本获取完整的对应源代码；源码地址以发布页面公示为准。</p>
        <hr style={{ border: "none", borderTop: "1px solid rgba(255, 255, 255, 0.15)", margin: "12px 0" }} />

        <h3 style={{ fontSize: 15, fontWeight: 700, margin: "16px 0 8px" }}>二、用户义务</h3>
        <p style={{ fontWeight: 600, marginTop: 8 }}>2.1 版权声明</p>
        <p>您在分发本软件（无论是否经过修改）时，必须保留原始的版权声明、许可声明与 NOTICE 文件。</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>2.2 Copyleft 条款</p>
        <p>如果您修改了本软件并进行分发，您必须：</p>
        <p>- 明确标注您对软件所做的修改及日期</p>
        <p>- 以相同的 AGPL-3.0 协议发布您的修改版本</p>
        <p>- 提供修改后版本的完整源代码</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>2.3 商标</p>
        <p>本协议不授予任何商标许可。「小肥鱼」「FatFish」名称与标识、以及上游「NexBox」「新境盒」名称与标识，均不在代码许可范围内；分发修改版时不得使用上述名称与标识暗示官方来源或背书。</p>
        <hr style={{ border: "none", borderTop: "1px solid rgba(255, 255, 255, 0.15)", margin: "12px 0" }} />

        <h3 style={{ fontSize: 15, fontWeight: 700, margin: "16px 0 8px" }}>三、免责声明</h3>
        <p style={{ fontWeight: 600, marginTop: 8 }}>3.1 无担保声明</p>
        <p>本软件按"<strong>原样</strong>"（AS IS）提供，不提供任何明示或暗示的担保，包括但不限于对适销性、特定用途适用性、非侵权性的暗示担保。</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>3.2 责任限制</p>
        <p>在法律允许的最大范围内，作者及贡献者不对因使用或无法使用本软件而导致的任何损害承担责任，包括但不限于直接、间接、偶然、特殊、后果性损害，以及利润损失、数据丢失与业务中断。</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>3.3 使用风险</p>
        <p>使用本软件的全部风险由您自行承担。本软件涉及系统级操作（内存清理、注册表修改、系统优化、驱动安装等），虽已尽最大努力保证安全性，仍无法完全排除意外情况。建议在使用系统优化功能前备份重要数据并创建系统还原点。</p>
        <hr style={{ border: "none", borderTop: "1px solid rgba(255, 255, 255, 0.15)", margin: "12px 0" }} />

        <h3 style={{ fontSize: 15, fontWeight: 700, margin: "16px 0 8px" }}>四、第三方组件</h3>
        <p>本软件包含以下第三方组件，各组件受其各自许可证约束。完整清单与归属见安装目录下的 THIRD-PARTY-NOTICES.md。</p>
        <table style={{ width: "100%", borderCollapse: "collapse", margin: "8px 0", fontSize: 12 }}>
          <thead>
            <tr style={{ background: "rgba(255, 255, 255, 0.06)", borderBottom: "1px solid rgba(255, 255, 255, 0.15)" }}>
              <th style={{ padding: "6px 8px", textAlign: "left", fontWeight: 600 }}>组件名称</th>
              <th style={{ padding: "6px 8px", textAlign: "left", fontWeight: 600 }}>许可证</th>
              <th style={{ padding: "6px 8px", textAlign: "left", fontWeight: 600 }}>说明</th>
            </tr>
          </thead>
          <tbody>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>NexBox（上游项目）</td><td style={{ padding: "5px 8px" }}>GPL-3.0</td><td style={{ padding: "5px 8px" }}>本衍生作品的基础</td></tr>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>nx-dl-engine / FluxDown</td><td style={{ padding: "5px 8px" }}>AGPL-3.0</td><td style={{ padding: "5px 8px" }}>多线程下载引擎</td></tr>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>ViVe</td><td style={{ padding: "5px 8px" }}>GPL-3.0</td><td style={{ padding: "5px 8px" }}>Windows 隐藏功能开关实现参考与代码移植</td></tr>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>Tauri</td><td style={{ padding: "5px 8px" }}>MIT / Apache-2.0</td><td style={{ padding: "5px 8px" }}>桌面应用框架</td></tr>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>React</td><td style={{ padding: "5px 8px" }}>MIT</td><td style={{ padding: "5px 8px" }}>前端框架</td></tr>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>LibreHardwareMonitorLib</td><td style={{ padding: "5px 8px" }}>MPL-2.0</td><td style={{ padding: "5px 8px" }}>硬件监控库</td></tr>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>NVIDIA Profile Inspector</td><td style={{ padding: "5px 8px" }}>MIT</td><td style={{ padding: "5px 8px" }}>NVIDIA 配置工具</td></tr>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>PawnIO</td><td style={{ padding: "5px 8px" }}>GPL-2.0-or-later（含驱动链接例外）</td><td style={{ padding: "5px 8px" }}>底层硬件访问驱动</td></tr>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>NVIDIA NVAPI</td><td style={{ padding: "5px 8px" }}>NVIDIA 专有许可</td><td style={{ padding: "5px 8px" }}>编译期链接，不单独再分发</td></tr>
            <tr style={{ borderBottom: "1px solid rgba(255, 255, 255, 0.06)" }}><td style={{ padding: "5px 8px" }}>FxSound 虚拟音频驱动</td><td style={{ padding: "5px 8px" }}>专有（FxSound LLC）</td><td style={{ padding: "5px 8px" }}>随包分发，再分发需授权</td></tr>
          </tbody>
        </table>
        <hr style={{ border: "none", borderTop: "1px solid rgba(255, 255, 255, 0.15)", margin: "12px 0" }} />

        <h3 style={{ fontSize: 15, fontWeight: 700, margin: "16px 0 8px" }}>五、隐私声明</h3>
        <p style={{ fontWeight: 600, marginTop: 8 }}>5.1 数据收集</p>
        <p>本软件核心功能<strong>纯本地运行</strong>，不会主动收集或上传您的个人数据。</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>5.2 联网功能</p>
        <p>本衍生作品将上游的联网服务地址改为<strong>可配置项且默认为空</strong>。默认构建下，以下功能不发起任何网络请求：</p>
        <p>- 公告获取、广告展示、特别鸣谢与赞助名单</p>
        <p>- 社区工具列表与登录、自动更新检查</p>
        <p>- 外设驱动配置、QQ 群信息、贡献者名单</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>5.3 其他网络行为</p>
        <p>音乐播放、网速测试、Epic 限免、硬件驱动下载等功能会访问对应第三方平台，其数据处理遵循各平台隐私政策。</p>
        <hr style={{ border: "none", borderTop: "1px solid rgba(255, 255, 255, 0.15)", margin: "12px 0" }} />

        <h3 style={{ fontSize: 15, fontWeight: 700, margin: "16px 0 8px" }}>六、协议终止</h3>
        <p>如果您违反本协议的任何条款，您的许可将自动终止。协议终止后，您必须停止使用本软件并销毁所持有的全部副本。</p>
        <hr style={{ border: "none", borderTop: "1px solid rgba(255, 255, 255, 0.15)", margin: "12px 0" }} />

        <h3 style={{ fontSize: 15, fontWeight: 700, margin: "16px 0 8px" }}>七、其他条款</h3>
        <p style={{ fontWeight: 600, marginTop: 8 }}>7.1 协议修订</p>
        <p>作者保留随时修订本协议的权利。修订后的协议将在软件更新时生效。</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>7.2 可分割性</p>
        <p>如果本协议的任何条款被有管辖权的法院认定为无效或不可执行，该条款的无效不影响本协议其他条款的效力。</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>7.3 完整协议</p>
        <p>本协议构成您与作者之间关于使用本软件的完整协议，并取代所有先前的口头或书面协议。</p>

        <p style={{ fontWeight: 600, marginTop: 8 }}>7.4 联系信息</p>
        <p>项目仓库、问题反馈等联系方式以发布页面公示为准。</p>
        <hr style={{ border: "none", borderTop: "1px solid rgba(255, 255, 255, 0.15)", margin: "12px 0" }} />

        <p style={{ fontWeight: 600 }}>继续安装即表示您已阅读并同意本协议的全部条款。</p>
      </div>
    </div>
  );
}
