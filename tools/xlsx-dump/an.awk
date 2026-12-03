BEGIN{FS="\t"; OFS="\t"}
NR==FNR{
  if($1==1 && $4=="" && $5 ~ /^[0-9]+$/){ r1[$2]=$5; n1++ }
  if($1==2){ hdr[$2]=$5 }
  if($2==1){ lab[$1]=$5 }
  if($2>=2 && $1>=3){ cell[$1","$2]=$5; frm[$1","$2]=$6 }
  next
}
FNR==1{
  # order row1 cols
  m=0; for(c in r1){ cols[++m]=c+0 }
  # sort
  for(i=1;i<=m;i++)for(j=i+1;j<=m;j++)if(cols[j]<cols[i]){t=cols[i];cols[i]=cols[j];cols[j]=t}
  for(i=1;i<=m;i++){ k=i-1; mon[cols[i]]=sprintf("%04d-%02d",2019+int(k/12),k%12+1); start[i]=cols[i] }
  if(Q=="check"){ print "row1 date cells:", m, "first", r1[cols[1]], "last", r1[cols[m]]; }
}
function month(c,   i,b){ b=""; for(i=1;i<=m;i++){ if(start[i]<=c) b=mon[start[i]]; else break } return b }
function role(c){ return hdr[c] }
Q=="check" && FNR==1 { for(i=1;i<=6;i++) print start[i], mon[start[i]]; for(c=2;c<=20;c++) print c, role(c) }
Q=="b" && $1>=3 && $1<=91 && role($2)=="ce" && ($5 ~ /(^|[ |(])b[0-9]/ || $5 ~ /(^|[ |(])b( |$|\|)/) { print $3$1, month($2), lab[$1], $5, frm[$1","$2+1] }
Q=="yn" && $1>=3 && $1<=91 && role($2)=="yn" && $5!="" && $5!="0" && $5!="1" { print $3$1, month($2), lab[$1], $5, cell[$1","$2-2], frm[$1","$2-1]==""?cell[$1","$2-1]:frm[$1","$2-1] }
Q=="rows" && ($1==R) && $2>=2 && $5!="" { print $3$1, month($2), role($2), $5, $6 }
Q=="lab" && $2==1 && $1>=93 { print $1, $5 }
Q=="find" && $5 ~ P { print $3$1, month($2), lab[$1], role($2), $5, $6 }
Q=="findf" && $6 ~ P { print $3$1, month($2), lab[$1], role($2), $5, $6 }
Q=="lab2" && $1>=93 && $1<=160 && role($2)=="ce" && $4=="s" { k=$1"|"$5; if(!(k in seen)){seen[k]=1; first[k]=month($2)}; last[k]=month($2); cnt[k]++ }
END { if(Q!="lab2") exit; for(k in seen){ split(k,a,"|"); print a[1], a[2], first[k], last[k], cnt[k] } }
Q=="rowsM" && ($1>=R1 && $1<=R2) && $2>=2 && $5!="" && month($2)==M && role($2)!="t/cat" { print $3$1, month($2), role($2), $5, $6 }
Q=="codes" && $1>=3 && $1<=91 && role($2)=="ce" && $4=="s" {
  n=split("b bm r rl lr sr rf si s cc li", C, " ");
  for(i=1;i<=n;i++){ re="(^|[ |(])" C[i] "[0-9.]"; if($5 ~ re){ y=substr(month($2),1,4); cnt[C[i]"|"y]++; if(!(C[i] in fm)) fm[C[i]]=month($2); lm[C[i]]=month($2) } }
}
END { if(Q=="codes"){ for(k in cnt){ print k, cnt[k] } for(c in fm) print "RANGE", c, fm[c], lm[c] } }
