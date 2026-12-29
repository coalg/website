---
title: "火曜日にプリンターが印刷できないバグ"
series: weird-bug-folklore
order: 12
publishedAt: 2023-07-21
draft: false
---

今日、あるブログで興味深いバグについての言及を見つけた。そのバグは、時おり一部の人が文書の印刷に失敗するということだった。その後、コメントで妻が火曜日になると印刷が出来ないと不満を漏らしていることを指摘している人がいた。

バグレポートを読むと、他のアプリケーションでは問題なく印刷できたので、OpenOfficeのバグに違いないと主張している人がいた。また、このバグは起こったり起こらなかったりすると指摘する人もいた。別のユーザーは解決策を見つけていた：OpenOfficeを一度削除して、再インストールすることだ（Ubuntuでは簡単な作業だ）。彼は木曜日に、これで印刷の問題が解決したと報告した。

その2週間後の火曜日、その解決策は結局うまく行かなかったと報告された。ほぼ4ヶ月後、あるUbuntuハッカーの妻がOpenOfficeが火曜日に印刷できないと訴えた。

この問題は「file」という*NIXプログラムに起因しているようだった。このユーティリティはファイルの種類を検出するためにパターン処理を行う。例えばファイルが `%!` で始まり、 `PS-Adobe`が続く場合、それはPostScriptファイルである。OpenOfficeは日付をPostsScriptファイルとして出力しているようだった。そして火曜日の記述形式は `%%CreationDate: (Tue MMM D hh:mm ...`のようになるのである。

そして、`file`プログラムのパターン認識にはバグがあり、PostScriptファイルの `Tue`という記述がErlang JAMファイルとして認識されて、それによりプリンタに送られなかったことが推察された。

Erlang JAMファイルのファイル形式は以下の通り。

```
4 string Tue Jan 22 14:32:44 MET 1991 Erlang JAM file - version 4.2
```

これは次のようであるべきだった。

```
4 string Tue\ Jan\ 22\ 14:32:44\ MET\ 1991 Erlang JAM file - version 4.2
```

`file`は1600以上のファイルとマッチングを試みるため、そのうちにこのような間違いがあっても不思議はない。このケースでは、Erlang JAMファイルとの照合をPostScriptファイルより前にマッチングしているのだ。

[Bug #248619 “file incorrectly labeled as Erlang JAM file (OOo do...” : Bugs : file package : Ubuntu](https://bugs.launchpad.net/ubuntu/+source/file/+bug/248619)

## 参考文献

- [The RISKS Digest Volume 25 Issue 77](http://catless.ncl.ac.uk/Risks/25/77#subj14.1)
