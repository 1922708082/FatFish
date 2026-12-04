package com.nexbox.app.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.dp
import com.nexbox.app.R

/**
 * 开屏画面：纯黑背景，中央为标语（tagline），底部为左右排列的小肥鱼双 Logo。
 * 画面本身无入场动画，仅在结束时由外层 AnimatedVisibility 做淡出。
 */
@Composable
fun SplashScreen() {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black),
    ) {
        // 中间：标语「享受每一场游戏」（1500x300，按 5:1 给尺寸避免拉伸）
        Image(
            painter = painterResource(R.drawable.tagline),
            contentDescription = "享受每一场游戏",
            contentScale = ContentScale.Fit,
            modifier = Modifier
                .align(Alignment.Center)
                .padding(horizontal = 40.dp)
                .size(width = 300.dp, height = 60.dp),
        )
        // 底部：小肥鱼双 Logo（图形标识在前、中文标准字在后，左右排列）
        // 标识为正方形插画，标准字按 391:130 的比例给尺寸，避免被拉伸。
        Row(
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding()
                .padding(bottom = 56.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Image(
                painter = painterResource(R.drawable.logo_nexbox),
                contentDescription = "小肥鱼标识",
                contentScale = ContentScale.Fit,
                modifier = Modifier.size(30.dp),
            )
            Image(
                painter = painterResource(R.drawable.logo_chinese),
                contentDescription = "小肥鱼",
                contentScale = ContentScale.Fit,
                modifier = Modifier.size(width = 96.dp, height = 32.dp),
            )
        }
    }
}
