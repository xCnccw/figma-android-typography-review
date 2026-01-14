/// <reference types="@figma/plugin-typings" />

/**
 * Android Font and Typography Simulation Preview Plugin
 * Core logic for cloning design and applying Android-specific typography rules.
 */

figma.showUI(__html__, { width: 320, height: 480, title: "Android Design & Visual Preview" });

// --- Configuration & Constants ---

const PAGE_NAME = "Android Visual Preview";
const WATERMARK_TEXT = "Android Visual Preview";

const FONT_MAP: { [key: string]: string } = {
  "PingFang SC": "Noto Sans SC",
  "SF Pro": "Roboto",
  "SF Pro Text": "Roboto",
  "SF Pro Display": "Roboto",
  // 新增常见中文字体映射
  "Yuanti TC": "Noto Sans TC",
  "FZLanTingHeiS-H-GB": "Noto Sans SC",
  "Lantinghei SC": "Noto Sans SC",
  "Microsoft YaHei": "Noto Sans SC",
  "Hiragino Sans GB": "Noto Sans SC",
  // 新增腾讯字体映射
  "TCloud Number": "Roboto",
  // 新增汉仪字体映射
  "HYYaKuHeiW": "Noto Sans SC",
};

// Font weight mapping rules
const WEIGHT_MAP: { [key: string]: string } = {
  "Thin": "Regular",
  "Light": "Regular",
  "Regular": "Regular",
  "Medium": "Bold",
  "Semibold": "Bold",
  "Bold": "Bold",
  "Heavy": "Bold",
  "Black": "Bold",
};

const NUMERIC_WEIGHT_MAP: { [key: number]: string } = {
  100: "Regular",
  200: "Regular",
  300: "Regular",
  400: "Regular",
  500: "Bold",
  600: "Bold",
  700: "Bold",
  800: "Bold",
  900: "Bold",
};

interface PluginOptions {
  adjustLineHeight: boolean;
  clampLetterSpacing: boolean;
  mode: 'page' | 'selection';
  selection?: string[];
}

let currentOptions: PluginOptions = {
  adjustLineHeight: true,
  clampLetterSpacing: true,
  mode: 'selection',
  selection: []
};

// --- Message Handling ---

figma.ui.onmessage = async (msg) => {
  if (msg.type === 'generate-preview') {
    currentOptions = msg.options;
    await startGeneration();
  } else if (msg.type === 'confirm-overwrite-result') {
    if (msg.result === 'overwrite') {
      await startGeneration(true);
    } else {
      await startGeneration(false, true);
    }
  }
};

// 监听选择变化
figma.on('selectionchange', async () => {
  const selection = figma.currentPage.selection;
  
  // 构建选择信息
  const selectionIds = [];
  const selectionInfo = [];
  
  for (const node of selection) {
    selectionIds.push(node.id);
    
    // 获取元素预览图像
    let imageData = null;
    try {
      // 导出为PNG格式的图像数据
      const exportSettings: ExportSettings = {
        format: 'PNG' as const,
        constraint: { type: 'SCALE' as const, value: 1 }
      };
      const bytes = await node.exportAsync(exportSettings);
      // 将Uint8Array转换为base64字符串
      imageData = `data:image/png;base64,${figma.base64Encode(bytes)}`;
    } catch (error) {
      console.warn(`无法导出元素 ${node.name} 的图像:`, error);
    }
    
    selectionInfo.push({
      id: node.id,
      name: node.name || '未命名',
      type: node.type,
      x: node.x || 0,
      y: node.y || 0,
      width: node.width || 0,
      height: node.height || 0,
      imageData: imageData
    });
  }
  
  // 发送选择变化信息到UI
  figma.ui.postMessage({
    type: 'selection-changed',
    selection: selectionIds,
    selectionInfo: selectionInfo
  });
});

// --- Core Logic ---

async function startGeneration(forceOverwrite = false, createNewCopy = false) {
  try {
    // 检查选择模式
    if (currentOptions.mode === 'selection') {
      const selection = figma.currentPage.selection;
      if (selection.length === 0) {
        figma.notify("请先选择要转换的元素");
        return;
      }
    }

    const existingPage = figma.root.findChild(node => node.name === PAGE_NAME && node.type === "PAGE") as PageNode;
    
    let targetPage: PageNode;

    if (existingPage && !forceOverwrite && !createNewCopy) {
      figma.ui.postMessage({ 
        type: 'confirm-overwrite', 
        message: `页面 "${PAGE_NAME}" 已存在。是否覆盖现有页面？` 
      });
      return;
    }

    if (existingPage && forceOverwrite) {
      // Clear existing page content
      for (const child of existingPage.children) {
        child.remove();
      }
      targetPage = existingPage;
    } else if (createNewCopy) {
      let count = 2;
      let newName = `${PAGE_NAME} (${count})`;
      while (figma.root.findChild(node => node.name === newName)) {
        count++;
        newName = `${PAGE_NAME} (${count})`;
      }
      targetPage = figma.createPage();
      targetPage.name = newName;
    } else {
      targetPage = figma.createPage();
      targetPage.name = PAGE_NAME;
    }

    console.log(`创建/使用页面: ${targetPage.name}`);

    const sourcePage = figma.currentPage;
    
    // 根据模式决定要处理的内容
    let nodesToProcess: readonly SceneNode[];
    
    if (currentOptions.mode === 'selection') {
      nodesToProcess = figma.currentPage.selection;
      console.log(`选择模式: 处理 ${nodesToProcess.length} 个选中元素`);
    } else {
      nodesToProcess = sourcePage.children;
      console.log(`整页模式: 处理 ${nodesToProcess.length} 个页面元素`);
    }
    
    // Clone and process contents
    for (const child of nodesToProcess) {
      const clone = child.clone();
      targetPage.appendChild(clone);
      
      // Process the clone and its descendants
      await processNode(clone);
      
      // Add Watermark to top-level frames
      if (clone.type === "FRAME" || clone.type === "COMPONENT" || clone.type === "COMPONENT_SET") {
        await addWatermark(clone as FrameNode);
      }
    }

    // Finalize
    figma.currentPage = targetPage;
    const firstFrame = targetPage.children.find(c => c.type === "FRAME") || targetPage.children[0];
    if (firstFrame) {
      figma.viewport.scrollAndZoomIntoView([firstFrame]);
      targetPage.selection = [firstFrame];
    }

    const modeText = currentOptions.mode === 'selection' ? '选中元素' : '整页内容';
    figma.notify(`Android 预览生成成功！已转换${modeText}到页面: ${targetPage.name}`);
    console.log(`成功切换到页面: ${targetPage.name}`);
  } catch (error) {
    console.error("生成预览时出错:", error);
    figma.notify("生成预览失败，请查看控制台了解详情");
  }
}

async function processNode(node: SceneNode) {
  if (node.type === "TEXT") {
    await transformTextNode(node as TextNode);
  } else if ("children" in node) {
    for (const child of node.children) {
      await processNode(child);
    }
  }
}

async function transformTextNode(node: TextNode) {
  try {
    // Handle mixed fonts/styles if any (simplified for this task)
    if (node.fontName === figma.mixed) {
        // For mixed fonts, we would need to iterate through segments. 
        // For MVP, we'll try to handle the main font or skip if too complex.
        console.warn("Mixed fonts detected on node, skipping complex mapping.");
        return;
    }

    const originalFont = node.fontName as FontName;
    let newFamily = originalFont.family;
    let newStyle = originalFont.style;

    // 1. Font Family Mapping
    for (const [key, value] of Object.entries(FONT_MAP)) {
      if (originalFont.family.includes(key)) {
        newFamily = value;
        break;
      }
    }

    if (newFamily === originalFont.family) {
      console.warn(`未知字体: ${originalFont.family}`);
    }

    // 2. Weight Mapping
    // Extract weight from style string (e.g., "Medium Italic" -> "Medium")
    const styleParts = originalFont.style.split(' ');
    const weightName = styleParts[0]; // Usually the first word is weight
    
    let targetWeight = "Regular";
    if (WEIGHT_MAP[weightName]) {
      targetWeight = WEIGHT_MAP[weightName];
    } else {
      // Fallback or numeric check if applicable (Figma API doesn't give weight number directly easily)
      // Check if it's already "Bold" or "Regular"
      if (weightName === "Bold" || weightName === "Regular") {
        targetWeight = weightName;
      }
    }

    if (weightName === "Medium") {
        console.info("应用 Android 规则: Medium 及以上 → Bold");
    }

    // Preserve Italic if present
    const isItalic = originalFont.style.toLowerCase().includes("italic");
    newStyle = targetWeight + (isItalic ? " Italic" : "");

    // Load and Apply
    const newFontName: FontName = { family: newFamily, style: newStyle };
    try {
        await figma.loadFontAsync(newFontName);
        node.fontName = newFontName;
    } catch (e) {
        console.error(`字体加载失败: ${newFamily} ${newStyle}，使用备用字体`);
        // Fallback to basic font if map fails
        const fallbackFont = { family: "Inter", style: targetWeight };
        await figma.loadFontAsync(fallbackFont);
        node.fontName = fallbackFont;
    }

    // 3. Line Height Adjustment
    if (currentOptions.adjustLineHeight) {
        const lh = node.lineHeight as LineHeight;
        if (lh && lh.unit === "AUTO") {
            const fontSize = node.fontSize as number;
            node.lineHeight = { unit: "PIXELS", value: Math.round(fontSize * 1.15 * 10) / 10 };
        } else if (lh && lh.unit === "PIXELS") {
            node.lineHeight = { unit: "PIXELS", value: Math.round(lh.value * 1.1 * 10) / 10 };
        }
    }

    // 4. Letter Spacing Clamping
    if (currentOptions.clampLetterSpacing) {
        const ls = node.letterSpacing as LetterSpacing;
        if (ls && ls.unit === "PIXELS" && ls.value > 0.5) {
            node.letterSpacing = { unit: "PIXELS", value: 0.5 };
            console.info(`字间距已限制为 0.5px: ${node.name}`);
        }
    }

    // 5. Layout Safety & Overflow
    await handleLayoutSafety(node);

  } catch (err) {
    console.error(`处理文本节点 ${node.name} 时出错:`, err);
  }
}

async function handleLayoutSafety(node: TextNode) {
    const originalHeight = node.height;
    
    // Trigger auto-height if it was fixed but now overflows
    // We check if the node height needs to increase to fit the new text metrics
    // Figma's textAutoResize property can help
    
    // Temporarily set to HEIGHT to see required height
    if (node.textAutoResize === "NONE") {
        node.textAutoResize = "HEIGHT";
        const newHeight = node.height;
        
        if (newHeight > originalHeight) {
            // If parent is auto layout, we keep the new height
            const parent = node.parent;
            const isAutoLayout = parent && "layoutMode" in parent && parent.layoutMode !== "NONE";
            
            if (isAutoLayout) {
                // Auto layout handles it
                node.textAutoResize = "HEIGHT";
            } else {
                // In absolute layout, if we auto-increased height, it might overlap.
                // We keep the increase but flag it.
                node.setPluginData("androidOverflowWarning", "true");
            }
        } else {
            // Restore if no overflow detected
            node.textAutoResize = "NONE";
            node.resize(node.width, originalHeight);
        }
    }
}

async function addWatermark(frame: FrameNode) {
    // Check if watermark already exists
    const existing = frame.findChild(n => n.name === "AndroidWatermark");
    if (existing) return;

    try {
        const watermark = figma.createText();
        watermark.name = "AndroidWatermark";
        
        const font = { family: "Inter", style: "Regular" };
        await figma.loadFontAsync(font);
        watermark.fontName = font;
        
        watermark.characters = WATERMARK_TEXT;
        watermark.fontSize = 10;
        watermark.fills = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }];
        watermark.opacity = 0.3;
        watermark.locked = true;
        
        // 先添加到父容器
        frame.appendChild(watermark);
        
        // 然后设置位置
        const padding = 10;
        watermark.x = frame.width - watermark.width - padding;
        watermark.y = frame.height - watermark.height - padding;
        
        // 只有在满足条件时才尝试设置绝对定位
        try {
            if (frame.layoutMode === "NONE") {
                watermark.layoutPositioning = "ABSOLUTE";
            }
        } catch (layoutError) {
            console.warn("无法为水印设置绝对定位:", layoutError);
            // 如果设置绝对定位失败，保持默认定位
        }
        
        console.log(`水印已添加到画板: ${frame.name}`);
    } catch (error) {
        console.warn("添加水印失败:", error);
    }
}
