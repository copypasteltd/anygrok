import json
import sys
sys.stdout.reconfigure(encoding='utf-8')
from pathlib import Path
from collections import Counter
from openpyxl import Workbook,load_workbook
from openpyxl.styles import Font,PatternFill,Alignment
from openpyxl.worksheet.table import Table,TableStyleInfo
ROOT=Path(__file__).resolve().parents[2]
data=json.loads((ROOT/'docs/remediation/final-status.json').read_text(encoding='utf-8'))
wb=Workbook(); summary=wb.active; summary.title='交付结论'
for row in [('项目','AnyGrok v0.5.0'),('结论','部分交付，不是全面完成；生产放行 HOLD'),('工作包数',65),('源码机制已实现/本地验证',40),('仍有部分开发或集成缺口',23),('需外部权威或原生能力裁定',2),('Vitest通过',1284),('Vitest失败',0),('PG集成测试跳过',2),('独立Node发布测试通过',72),('浏览器业务流程通过',9),('浏览器宽度','320 / 768 / 1440'),('完整目标已达成',False),('计数限制','fixture导入会重复case；测试数不是独立需求数。局部报告不能累加。'),('数据库及真实资源','PG迁移/权限/并发、OAuth/商户/现金/native真实调用未验。'),('首要源码缺口','正式Key写入缺独立来源证明与精确normalized claim/apply重演，派发前关闭。'),('文件依据','docs/remediation/final-status.json')]: summary.append(row)
ws=wb.create_sheet('65项对照')
headers=['编号','工作包','阶段','领域','源码状态','本轮实现','剩余开发或验证','需求引用','原Gap IDs','代码路径','外部验收','完整验收完成']
ws.append(headers)
labels={'implemented_local':'已实现/本地验证','implemented':'源码机制已实现','partial':'仍有缺口','external_authority_required':'需外部权威'}
for w in data['workPackages']:
 ws.append([w['id'],w['title'],w['phase'],w['area'],labels[w['sourceStatus']],w['sourceSummary'],w['remainingDevelopmentOrVerification'],'; '.join(w['requirementRefs']),'; '.join(w['rawGapIds']),'\n'.join(w['sourcePaths']),'NOT_RUN',False])
t=Table(displayName='WorkPackages',ref=f'A1:L{ws.max_row}');t.tableStyleInfo=TableStyleInfo(name='TableStyleMedium2',showRowStripes=True);ws.add_table(t);ws.freeze_panes='C2'
widths=[10,42,10,15,23,64,82,45,42,64,18,18]
for col,width in zip('ABCDEFGHIJKL',widths): ws.column_dimensions[col].width=width
security=wb.create_sheet('终轮安全处置');security.append(['编号','处置状态','最小修复/明确限制','证据'])
for f in data['security']['findings']:security.append([f['id'],f['status'],f['change'],f['evidence']])
security.freeze_panes='A2';security.column_dimensions['A'].width=25;security.column_dimensions['B'].width=43;security.column_dimensions['C'].width=110;security.column_dimensions['D'].width=75
refs=wb.create_sheet('验证证据');refs.append(['检查','结果','范围/限制','路径'])
for row in [('完整回归','1284 PASS / 0 FAIL / 2 SKIP','70文件；真实PG跳过；不是1284项独立需求','docs/remediation/integrated-tests-final.json'),('浏览器','9流程+三宽度 PASS','真实本地HTTP，无真实OAuth/钱/模型','docs/remediation/browser-v05/report.json'),('前端构建','site/app/ops PASS','canary检查通过，不是完整泄漏审计','docs/remediation/final-artifacts-validation.json'),('供应链','447包，75缺许可证元数据','法律/CVE审查 NOT_RUN','docs/remediation/supply-chain-final/supply-chain-status.json'),('运行手册','候选版操作契约','部署模板未安装，不是生产放行','docs/remediation/v05-runbook.md'),('完整状态','生产HOLD','goalAchieved=false','docs/remediation/final-status.json')]:refs.append(row)
for col,width in [('A',24),('B',45),('C',80),('D',88)]: refs.column_dimensions[col].width=width
summary.column_dimensions['A'].width=35;summary.column_dimensions['B'].width=130
for sheet in wb:
 for cell in sheet[1]: cell.font=Font(name='Microsoft YaHei',bold=True,color='FFFFFF');cell.fill=PatternFill('solid',fgColor='183E57')
 for row in sheet.iter_rows(min_row=2):
  for cell in row:cell.font=Font(name='Microsoft YaHei',size=10);cell.alignment=Alignment(vertical='top',wrap_text=True)
 sheet.sheet_view.showGridLines=False
 sheet.auto_filter.ref=sheet.dimensions
 sheet.print_options.horizontalCentered=True
 sheet.sheet_properties.pageSetUpPr.fitToPage=True
 sheet.page_setup.orientation='landscape';sheet.page_setup.paperSize=sheet.PAPERSIZE_A3;sheet.page_setup.fitToWidth=1;sheet.page_setup.fitToHeight=0
for row in range(2,ws.max_row+1):
 ws.row_dimensions[row].height=120
 color='FFF2CC' if ws.cell(row,5).value=='仍有缺口' else 'D9EAD3' if ws.cell(row,5).value in ['已实现/本地验证','源码机制已实现'] else 'F4CCCC'
 ws.cell(row,5).fill=PatternFill('solid',fgColor=color)
out=ROOT/'docs/remediation/AnyGrok-v0.5-65项补齐状态.xlsx';wb.save(out)
check=load_workbook(out,data_only=False);assert check.sheetnames==['交付结论','65项对照','终轮安全处置','验证证据'];assert check['65项对照'].max_row==66;assert [check['65项对照'].cell(i+2,1).value for i in range(65)]==[w['id'] for w in data['workPackages']];assert all(check['65项对照'].cell(i,12).value is False for i in range(2,67))
print(json.dumps({'status':'PASS','file':str(out),'workPackages':65,'sheets':check.sheetnames,'visualInspection':'not performed; content and structure checked','productionRelease':'HOLD'},ensure_ascii=False))
